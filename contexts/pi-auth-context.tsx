"use client";

import React, { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { PI_NETWORK_CONFIG } from "@/lib/system-config";
import { setAuthToken, setInitialSession } from "@/lib/chess/api";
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
    const onError = () => reject(new Error("Không tải được Pi SDK. Hãy mở ứng dụng bằng Pi Browser và thử lại."));
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = "https://sdk.minepi.com/pi-sdk.js";
      script.async = true;
      document.head.appendChild(script);
    }
    if (window.Pi) resolve();
  });
  if (!window.Pi) throw new Error("Pi SDK chưa sẵn sàng. Vui lòng tải lại ứng dụng.");
}

export function PiAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authMessage, setAuthMessage] = useState("Đang khởi tạo Pi Network...");
  const [hasError, setHasError] = useState(false);

  const initialize = async () => {
    setIsAuthenticated(false);
    setHasError(false);
    try {
      setAuthMessage("Đang tải Pi SDK...");
      await loadPiSDK();
      setAuthMessage("Đang kết nối Pi Network...");
      await window.Pi!.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX });

      setAuthMessage("Vui lòng xác nhận đăng nhập Pi...");
      const auth = await window.Pi!.authenticate(["username"], () => {
        // This chess app does not create Pi payments during sign-in.
      });
      if (!auth?.accessToken) throw new Error("Pi SDK không trả về accessToken. Vui lòng đăng nhập lại.");

      setAuthMessage("Đang xác minh tài khoản với máy chủ...");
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
          ? "Không xác minh được tài khoản Pi. Vui lòng thử đăng nhập lại."
          : code === "DB_NOT_CONFIGURED"
            ? "Máy chủ chưa cấu hình cơ sở dữ liệu."
            : "Máy chủ không thể hoàn tất đăng nhập. Vui lòng thử lại.");
      }
      const session = data as SessionResponse;
      if (!session.token || !session.player) throw new Error("Máy chủ trả về phiên đăng nhập không hợp lệ.");
      setAuthToken(session.token);
      setInitialSession(session);
      setIsAuthenticated(true);
      setAuthMessage("Đăng nhập thành công.");
    } catch (error) {
      console.error("[PiAuth] Sign-in failed:", error);
      setHasError(true);
      setAuthMessage(error instanceof Error ? error.message : "Đăng nhập thất bại. Vui lòng thử lại.");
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
