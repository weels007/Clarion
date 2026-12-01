import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ActivityProvider } from "./lib/activity";
import { SessionProvider } from "./lib/session";
import "./index.css";

const root = document.getElementById("root");

if (root === null) {
  throw new Error("The document has no #root element.");
}

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <SessionProvider>
      <ActivityProvider>
        <App />
      </ActivityProvider>
    </SessionProvider>
  </React.StrictMode>,
);
