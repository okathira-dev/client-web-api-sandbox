import { CssBaseline } from "@mui/material";
import { createTheme, ThemeProvider } from "@mui/material/styles";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";

const theme = createTheme({
  // OS のライト／ダーク設定に追従する。
  colorSchemes: {
    light: { palette: { primary: { main: "#0b6e5d" } } },
    dark: { palette: { primary: { main: "#2fbf9f" } } },
  },
  typography: {
    // Webフォントは読み込まず、端末の日本語フォントを使う（外部への通信をしないため）。
    fontFamily:
      '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Meiryo, system-ui, sans-serif',
  },
  shape: { borderRadius: 4 },
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}
createRoot(rootEl).render(
  <StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </StrictMode>,
);
