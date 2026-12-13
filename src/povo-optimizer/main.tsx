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
  components: {
    // 入力欄の下の説明（範囲・エラー）は標準だと12pxで小さいので、13pxにする。
    MuiFormHelperText: {
      styleOverrides: { root: { fontSize: "0.8125rem" } },
    },
    // 入力欄の枠線は標準だと背景とのコントラスト比が 3:1 に届かないため、濃くする。
    MuiOutlinedInput: {
      styleOverrides: {
        notchedOutline: ({ theme }) => ({
          borderColor: "rgba(0, 0, 0, 0.5)",
          ...theme.applyStyles("dark", {
            borderColor: "rgba(255, 255, 255, 0.45)",
          }),
        }),
      },
    },
  },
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
