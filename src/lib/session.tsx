/** The connected wallet, shared by the masthead and every page. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import {
  STUDIONET_CHAIN_ID,
  currentChainId,
  hasWallet,
  listAccounts,
  requestAccount,
  switchToStudionet,
  watchWallet,
} from "./wallet";

interface SessionValue {
  account: string | null;
  chainId: string | null;
  walletAvailable: boolean;
  wrongNetwork: boolean;
  connecting: boolean;
  message: string | null;
  connect: () => Promise<void>;
  switchNetwork: () => Promise<void>;
  refreshNetwork: () => Promise<void>;
  dismiss: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [walletAvailable] = useState<boolean>(() => hasWallet());

  useEffect(() => {
    let alive = true;

    // On load, only `eth_accounts`: it never opens a wallet prompt.
    void (async () => {
      const accounts = await listAccounts();
      const chain = await currentChainId();
      if (!alive) {
        return;
      }
      setAccount(accounts[0] ?? null);
      setChainId(chain);
    })();

    const stop = watchWallet({
      onAccounts: (accounts) => {
        if (!alive) {
          return;
        }
        setAccount(accounts[0] ?? null);
      },
      onChain: (next) => {
        if (!alive) {
          return;
        }
        setChainId(next);
      },
    });

    return () => {
      alive = false;
      stop();
    };
  }, []);

  const connect = useCallback(async () => {
    if (connecting) {
      return;
    }
    setConnecting(true);
    setMessage(null);
    try {
      const address = await requestAccount();
      if (address === null) {
        setMessage("The wallet did not share an account. Open it and approve this site.");
        return;
      }
      setAccount(address);
      setChainId(await currentChainId());
    } finally {
      setConnecting(false);
    }
  }, [connecting]);

  const switchNetwork = useCallback(async () => {
    const switched = await switchToStudionet();
    setChainId(await currentChainId());
    if (!switched) {
      setMessage("The wallet would not switch to Studionet. Add the network by hand and try again.");
    }
  }, []);

  const refreshNetwork = useCallback(async () => {
    setChainId(await currentChainId());
  }, []);

  const dismiss = useCallback(() => setMessage(null), []);

  const wrongNetwork =
    account !== null && chainId !== null && chainId.toLowerCase() !== STUDIONET_CHAIN_ID;

  const value = useMemo<SessionValue>(
    () => ({
      account,
      chainId,
      walletAvailable,
      wrongNetwork,
      connecting,
      message,
      connect,
      switchNetwork,
      refreshNetwork,
      dismiss,
    }),
    [
      account,
      chainId,
      walletAvailable,
      wrongNetwork,
      connecting,
      message,
      connect,
      switchNetwork,
      refreshNetwork,
      dismiss,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error("useSession must be used inside SessionProvider.");
  }
  return value;
}
