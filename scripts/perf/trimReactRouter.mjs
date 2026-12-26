/**
 * react-router without the parts only its framework and server-component modes run (DEC-606, 2026-12-25).
 *
 * The app is a plain <BrowserRouter> (src/App.tsx). <Link> still names the framework's page prefetcher, the route error
 * boundary still names the server-component error handler, and NavLink and Form are kept by their `displayName` lines,
 * so ~8 KB (minified) of code Helpr can never reach rode in app-shared on every page's boot:
 *  - usePrefetchBehavior returns [false, ref, {}] whenever there is no FrameworkContext, which only <HydratedRouter>
 *    provides; so <Link> never draws PrefetchPageLinks (it would throw without a data router);
 *  - RSCErrorHandler is drawn only when RSCRouterContext is set, which only the server-component router does;
 *  - nothing in src/ imports NavLink or Form.
 * vite.config.ts (plugin "react-router-without-framework") applies this to the build only; dev and tests keep the real
 * file. Every edit has to match exactly once: a react-router upgrade that moves one fails the build here, by name.
 * Guard: src/test/reactRouterTrim1225.test.ts.
 */
const EDITS = [
  { what: "usePrefetchBehavior", find: "function usePrefetchBehavior(prefetch, theirElementProps) {", put: "function usePrefetchBehavior() { return [false, React8.useRef(null), {}]; }\nfunction usePrefetchBehaviorUnused(prefetch, theirElementProps) {" },
  { what: "PrefetchPageLinks", find: "function PrefetchPageLinks({ page, ...linkProps }) {", put: "function PrefetchPageLinks() { return null; }\nfunction PrefetchPageLinksUnused({ page, ...linkProps }) {" },
  { what: "RSCErrorHandler", find: "function RSCErrorHandler({\n  children,\n  error\n}) {", put: "function RSCErrorHandler({ children }) { return children; }\nfunction RSCErrorHandlerUnused({\n  children,\n  error\n}) {" },
  { what: "NavLink", find: "var NavLink = React10.forwardRef(", put: "var NavLink = /* @__PURE__ */ React10.forwardRef(" },
  { what: "NavLink.displayName", find: 'NavLink.displayName = "NavLink";', put: "" },
  { what: "Form", find: "var Form = React10.forwardRef(", put: "var Form = /* @__PURE__ */ React10.forwardRef(" },
  { what: "Form.displayName", find: '\nForm.displayName = "Form";', put: "\n" },
];

/** The production file these edits are for (vite.config.ts aliases react-router to dist/production in the build). */
export const isReactRouterCore = (id, code) => /[\\/]react-router[\\/]dist[\\/]production[\\/]chunk-[\w-]+\.mjs$/.test(id) && code.includes("function PrefetchPageLinks(");

export function trimReactRouter(code, MagicString) {
  const s = new MagicString(code);
  for (const { what, find, put } of EDITS) {
    const at = code.indexOf(find);
    if (at === -1 || code.indexOf(find, at + 1) !== -1)
      throw new Error(`trimReactRouter: ${what} is not in react-router exactly once. The package changed: check scripts/perf/trimReactRouter.mjs against it, or drop the plugin.`);
    s.overwrite(at, at + find.length, put || " ");
  }
  return { code: s.toString(), map: s.generateMap({ hires: true }) };
}
