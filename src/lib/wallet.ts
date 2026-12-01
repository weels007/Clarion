/** The browser wallet, spoken to through EIP-1193 only. */

export interface Eip1193Provider {
  request(args: {
    method: string;
    params?: unknown[] | Record<string, unknown>;
  }): Promise<unknown>;
  on?(event: string, handler: (...args: unknown[]) => void): void;
  removeListener?(event: string, handler: (...args: unknown[]) => void): void;
}

export const STUDIONET_CHAIN_ID = "0xf22f"; // 61999

export const STUDIONET_PARAMS = {
  chainId: STUDIONET_CHAIN_ID,
  chainName: "GenLayer Studionet",
  nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
  rpcUrls: ["https://studio.genlayer.com/api"],
  blockExplorerUrls: ["https://explorer-studio.genlayer.com"],
};

export const EXPLORER = "https://explorer-studio.genlayer.com";

export function getProvider(): Eip1193Provider | null {
  if (typeof window === "undefined") {
    return null;
  }
  const candidate = (window as unknown as { ethereum?: Eip1193Provider }).ethereum;
  if (candidate === undefined || candidate === null) {
    return null;
  }
  return typeof candidate.request === "function" ? candidate : null;
}

export function hasWallet(): boolean {
  return getProvider() !== null;
}

/** Silent on load: `eth_accounts` never opens a wallet prompt. */
export async function listAccounts(): Promise<string[]> {
  const provider = getProvider();
  if (provider === null) {
    return [];
  }
  try {
    const accounts = await provider.request({ method: "eth_accounts" });
    return Array.isArray(accounts)
      ? accounts.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

let pendingRequest: Promise<string | null> | null = null;

/**
 * `eth_requestAccounts`, behind one shared in-flight promise: every caller
 * during a single click waits on the same wallet prompt.
 */
export function requestAccount(): Promise<string | null> {
  if (pendingRequest !== null) {
    return pendingRequest;
  }
  pendingRequest = (async () => {
    const provider = getProvider();
    if (provider === null) {
      return null;
    }
    try {
      const accounts = await provider.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts)) {
        return null;
      }
      const first = accounts.find((item): item is string => typeof item === "string");
      return first ?? null;
    } catch {
      return null;
    } finally {
      pendingRequest = null;
    }
  })();
  return pendingRequest;
}

export async function currentChainId(): Promise<string | null> {
  const provider = getProvider();
  if (provider === null) {
    return null;
  }
  try {
    const chainId = await provider.request({ method: "eth_chainId" });
    return typeof chainId === "string" ? chainId.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function onStudionet(): Promise<boolean> {
  const chainId = await currentChainId();
  return chainId === STUDIONET_CHAIN_ID;
}

/** `wallet_switchEthereumChain`, then `wallet_addEthereumChain` if unknown. */
export async function switchToStudionet(): Promise<boolean> {
  const provider = getProvider();
  if (provider === null) {
    return false;
  }
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: STUDIONET_CHAIN_ID }],
    });
  } catch {
    try {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [STUDIONET_PARAMS],
      });
    } catch {
      return false;
    }
  }
  return onStudionet();
}

export function watchWallet(handlers: {
  onAccounts: (accounts: string[]) => void;
  onChain: (chainId: string) => void;
}): () => void {
  const provider = getProvider();
  if (provider === null || typeof provider.on !== "function") {
    return () => undefined;
  }
  const accountsHandler = (payload: unknown) => {
    const accounts = Array.isArray(payload)
      ? payload.filter((item): item is string => typeof item === "string")
      : [];
    handlers.onAccounts(accounts);
  };
  const chainHandler = (payload: unknown) => {
    handlers.onChain(typeof payload === "string" ? payload.toLowerCase() : "");
  };

  provider.on("accountsChanged", accountsHandler);
  provider.on("chainChanged", chainHandler);

  return () => {
    if (typeof provider.removeListener === "function") {
      provider.removeListener("accountsChanged", accountsHandler);
      provider.removeListener("chainChanged", chainHandler);
    }
  };
}

export function explorerTx(hash: string): string {
  return `${EXPLORER}/tx/${hash}`;
}

export function explorerAddress(address: string): string {
  return `${EXPLORER}/address/${address}`;
}
