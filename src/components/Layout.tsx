import type { ReactNode } from "react";
import { shortHex } from "../lib/format";
import { CONTRACT_ADDRESS, IS_DEPLOYED } from "../lib/genlayer";
import { ROUTE_PATHS, href, useRoute } from "../lib/router";
import { useSession } from "../lib/session";
import { EXPLORER } from "../lib/wallet";
import { BellMark } from "./BellMark";
import { Notice } from "./Stamp";

const NAV: Array<{ path: keyof typeof ROUTE_PATHS; label: string }> = [
  { path: "landing", label: "The desk" },
  { path: "board", label: "Questions" },
  { path: "ask", label: "Ask" },
  { path: "desk", label: "My desk" },
  { path: "activity", label: "Activity" },
];

function WalletControl() {
  const session = useSession();

  if (!session.walletAvailable) {
    return (
      <div className="wallet">
        <span className="wallet__pill wallet__pill--quiet">No browser wallet</span>
      </div>
    );
  }

  if (session.account === null) {
    return (
      <div className="wallet">
        <button
          type="button"
          className="wallet__pill"
          onClick={() => {
            void session.connect();
          }}
          disabled={session.connecting}
        >
          {session.connecting ? "Connecting…" : "Connect wallet"}
        </button>
      </div>
    );
  }

  return (
    <div className="wallet">
      <span className="wallet__pill wallet__pill--quiet" title={session.account}>
        {shortHex(session.account, 6, 4)}
      </span>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const route = useRoute();
  const session = useSession();

  return (
    <div className="shell">
      <header className="masthead">
        <div className="masthead__rule" />
        <div className="masthead__top">
          <a className="masthead__mark" href={href(ROUTE_PATHS.landing)}>
            <BellMark size={38} />
            <span>
              <span className="masthead__kicker">A fact desk on GenLayer</span>
              <span className="masthead__title" style={{ display: "block" }}>
                Clarion
              </span>
            </span>
          </a>
          <WalletControl />
        </div>

        <div className="masthead__grid">
          <p className="masthead__standfirst">
            A reward is locked behind a question and the exact rule that makes an answer
            valid. Anyone may answer with one public URL. <em>The contract reads that page
            itself</em>, and the first answer the page proves takes the reward.
          </p>
          <div className="byline">
            Est. on Studionet · Chain 61999 · GEN
            <br />
            Desk address{" "}
            {IS_DEPLOYED ? (
              <a href={`${EXPLORER}/address/${CONTRACT_ADDRESS}`} target="_blank" rel="noreferrer">
                {shortHex(CONTRACT_ADDRESS, 8, 6)}
              </a>
            ) : (
              "not deployed yet"
            )}
          </div>
        </div>

        <div className="dateline">
          <span>
            Reads <strong>latest non-final</strong>
          </span>
          <span>Refreshes every 15 seconds</span>
          <span>Answers judged one at a time</span>
        </div>

        <nav className="nav" aria-label="Sections">
          {NAV.map((item) => {
            const active =
              route.name === item.path ||
              (item.path === "board" && route.name === "question");
            return (
              <a
                key={item.path}
                href={href(ROUTE_PATHS[item.path])}
                aria-current={active ? "page" : undefined}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      </header>

      {session.message === null ? null : (
        <div style={{ paddingTop: "1rem" }}>
          <Notice kind="error">
            {session.message}{" "}
            <button type="button" className="link-button" onClick={session.dismiss}>
              Dismiss
            </button>
          </Notice>
        </div>
      )}

      {session.wrongNetwork ? (
        <div style={{ paddingTop: "1rem" }}>
          <Notice kind="error">
            This wallet is on another network. The desk lives on Studionet (chain 61999).{" "}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                void session.switchNetwork();
              }}
            >
              Switch network
            </button>
          </Notice>
        </div>
      ) : null}

      <main>{children}</main>

      <footer className="colophon">
        <span>Clarion — one public source, one verdict, one payment</span>
        <span>
          <a href={href(ROUTE_PATHS.activity)}>Activity</a> ·{" "}
          <a href={EXPLORER} target="_blank" rel="noreferrer">
            Explorer
          </a>
        </span>
      </footer>
    </div>
  );
}
