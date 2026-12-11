import { useCallback, useState } from "react";
import { useMessage, usePostMessage } from "./MessageContext";
import { MESSAGE_TYPES, type RulerOptionsPayload } from "./messageProtocol";

export default function useRulerBridge() {
  const post = usePostMessage();
  const [options, setOptions] = useState<RulerOptionsPayload | null>(null);

  useMessage(MESSAGE_TYPES.RULER_ACTIVATE, (nextOptions) => {
    setOptions(nextOptions);
  });

  useMessage(MESSAGE_TYPES.RULER_DEACTIVATE, () => {
    setOptions(null);
  });

  const postText = useCallback((html: string) => {
    post(MESSAGE_TYPES.RULER_TEXT_UPDATE, html);
  }, [post]);

  return { options, postText };
}
