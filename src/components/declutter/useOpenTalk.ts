import { useSearchParams } from "react-router-dom";

/** Puts ?talk=<id> on the current address (the Declutter page opens the chat from it). */
export function useOpenTalk() {
  const [params, setParams] = useSearchParams();
  return (id: string) => {
    const next = new URLSearchParams(params);
    next.set("talk", id);
    setParams(next);
  };
}
