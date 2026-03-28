import React from "react";
import ReactDOM from "react-dom/client";
import { Agentation } from "agentation";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./styles/globals.css";
import App from "./App";

document.documentElement.classList.add("dark");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <TooltipProvider>
      <>
        <App />
        <Agentation />
      </>
    </TooltipProvider>
  </React.StrictMode>,
);
