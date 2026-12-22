import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "./index.css"
import App from "./App.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"

import { settings } from "./settings"
import { store, coloursChanged } from "./store"
const root = createRoot(document.getElementById("root")!)
async function start() {
  root.render(
    <p role="status" className="p-4">
      Loading settings…
    </p>
  )
  try {
    const { theme, colours } = await settings()
    store.dispatch(coloursChanged(colours))
    root.render(
      <StrictMode>
        <ThemeProvider defaultTheme={theme}>
          <App />
        </ThemeProvider>
      </StrictMode>
    )
  } catch {
    root.render(
      <div className="p-4">
        Unable to load settings from Kamaji.{" "}
        <button className="underline" onClick={start}>
          Try again
        </button>
      </div>
    )
  }
}
void start()
