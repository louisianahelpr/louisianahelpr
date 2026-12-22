/** JOB-259: "On my way" was just set somewhere with no job card open (the chat): the app-root watcher looks at once. */
export const EN_ROUTE_CHECK_EVENT = "lh:en-route-check";
export const askForEnRouteCheck = () => { window.dispatchEvent(new Event(EN_ROUTE_CHECK_EVENT)); };
