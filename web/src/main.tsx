import { createRoot } from "react-dom/client";
import App from "./App";
import { DevBackendNotice } from "./components/DevBackendNotice";
import { initStore } from "./lib/store";
import "./index.css";

const root = createRoot(document.getElementById("root")!);
const render = () =>
  root.render(
    <>
      <App />
      <DevBackendNotice />
    </>,
  );

// Restore the signed-in session first, so pages that need an account don't
// bounce people to the sign-in page while it loads. Render either way.
initStore().then(render, render);
