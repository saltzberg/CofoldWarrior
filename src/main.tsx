import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Application root was not found.");

// Mol* creates its own React root; avoiding StrictMode prevents duplicate viewer initialization.
createRoot(root).render(<App />);

