import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { installImeFocusBridge } from "./imeFocus";
import "./styles.css";
import "./pageIntro.css";
import "./taskDialog.css";
import "./mainAreaLayout.css";
import "./tagSidebar.css";
import "./workdayTimeStatus.css";
import "./calendarReadOnly.css";
import "./nonWorkingDate.css";
import "./projectManagement.css";
import "./taskExecutionHistory.css";
import "./taskListTypography.css";
import "./taskListToolbar.css";
import "./taskNote.css";
import "./themes.css";
import "./workplaceMarkers.css";
import "./taskExecutionStatus.css";
import "./dailyTimeline.css";
import "./report.css";

const webviewHost = (window as Window & { chrome?: { webview?: { postMessage: (message: string) => void } } }).chrome?.webview;
installImeFocusBridge(webviewHost);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
