"use client";

import React, { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { PI_NETWORK_CONFIG } from "@/lib/system-config";
import { setAuthToken, setInitialSession } from "@/lib/xiangqi/api";
import type { Product, SDKLiteInstance, UserPurchaseBalance } from "@/lib/sdklite-types";

type PiAuthResult = { accessToken: string; user?: { uid?: string; username?: string } };
type PiSdkGlobal = {
  init: (options: { version: string; sandbox: boolean }) => Promise<void> | void;
  authenticate: (scopes: string[], onIncompletePaymentFound: (payment: unknown) => void) => Promise<PiAuthResult>;
};
declare global { interface Window { Pi?: PiSdkGlobal } }

interface SessionResponse {
  token: string;
  player: { id: string; name: string; wins: number; losses: number; draws: number; isPi: boolean };
  activeGameId: string | null;
}

interface PiAuthContextType {
  isAuthenticated: boolean;
  authMessage: string;
  hasError: boolean;
  sdk: SDKLiteInstance | null;
  products: Product[] | null;
  restoredPurchases: UserPurchaseBalance[] | null;
  reinitialize: () => Promise<void>;
}
const PiAuthContext = createContext<PiAuthContextType | undefined>(undefined);

async function loadPiSDK(): Promise<void> {
  if (window.Pi) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://sdk.minepi.com/pi-sdk.js"]');
    const script = existing ?? document.createElement("script");
    const onLoad = () => resolve();
    const onError = () => reject(new Error("Couldn't load the Pi SDK. Please open the app in Pi Browser and try again."));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = "https://sdk.minepi.com/pi-sdk.js";
      script.async = true;
      document.head.appendChild(script);
    }
    if (window.Pi) resolve();
  });
  if (!window.Pi) throw new Error("Pi SDK isn't ready. Please reload the app.");
}

export function PiAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authMessage, setAuthMessage] = useState("Initializing Pi Network...");
  const [hasError, setHasError] = useState(false);

  const initialize = async () => {
    setIsAuthenticated(false);
    setHasError(false);
    try {
      setAuthMessage("Loading Pi SDK...");
      await loadPiSDK();
      setAuthMessage("Connecting to Pi Network...");
      await window.Pi!.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX });

      setAuthMessage("Please confirm your Pi sign-in...");
      const auth = await window.Pi!.authenticate(["username"], () => {
        // This Xiangqi app does not create Pi payments during sign-in.
      });
      if (!auth?.accessToken) throw new Error("Pi SDK did not return an accessToken. Please sign in again.");

      setAuthMessage("Verifying your account with the server...");
      const response = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ piAccessToken: auth.accessToken }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const code = typeof data.error === "string" ? data.error : "PI_AUTH_FAILED";
        throw new Error(code === "PI_AUTH_FAILED"
          ? "Couldn't verify your Pi account. Please try signing in again."
          : code === "DB_NOT_CONFIGURED"
            ? "The server database isn't configured."
            : "The server couldn't complete sign-in. Please try again.");
      }
      const session = data as SessionResponse;
      if (!session.token || !session.player) throw new Error("The server returned an invalid session.");
      setAuthToken(session.token);
      setInitialSession(session);
      setIsAuthenticated(true);
      setAuthMessage("Signed in successfully.");
    } catch (error) {
      console.error("[PiAuth] Sign-in failed:", error);
      setHasError(true);
      setAuthMessage(error instanceof Error ? error.message : "Sign-in failed. Please try again.");
    }
  };

  useEffect(() => { void initialize(); }, []);

  const value: PiAuthContextType = {
    isAuthenticated,
    authMessage,
    hasError,
    sdk: null,
    products: null,
    restoredPurchases: null,
    reinitialize: initialize,
  };
  return <PiAuthContext.Provider value={value}>{children}</PiAuthContext.Provider>;
}

export function usePiAuth() {
  const context = useContext(PiAuthContext);
  if (!context) throw new Error("usePiAuth must be used within a PiAuthProvider");
  return context;
}
