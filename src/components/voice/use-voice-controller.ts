"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createVoiceController,
  type CommandPolicy,
  type VoiceAdapter,
  type VoiceCommand,
  type VoiceController,
  type VoiceControllerState,
  type VoiceIntent,
} from "@/lib/voice/voice-control";

/**
 * React wiring for the shared voice controller. One controller per mounted
 * screen; it is disposed (listening stopped, listeners removed) on unmount.
 * Listening stops when the page is hidden, and never restarts by itself.
 */
export function useVoiceController(options: {
  adapter: VoiceAdapter;
  policy: CommandPolicy;
  onIntent: (intent: VoiceIntent) => void;
  blockedReason?: "switched_off" | "age_restricted" | null;
}) {
  const { adapter, policy, onIntent, blockedReason = null } = options;
  const controllerRef = useRef<VoiceController | null>(null);
  const onIntentRef = useRef(onIntent);
  onIntentRef.current = onIntent;
  const [state, setState] = useState<VoiceControllerState | null>(null);

  useEffect(() => {
    const controller = createVoiceController({ adapter, policy, blockedReason });
    controllerRef.current = controller;
    const offChange = controller.onChange(setState);
    const offIntent = controller.onIntent((intent) => onIntentRef.current(intent));
    setState(controller.state());
    void controller.probe();
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") controller.pageHidden();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const ticker = window.setInterval(() => controller.tick(), 500);
    return () => {
      window.clearInterval(ticker);
      document.removeEventListener("visibilitychange", onVisibility);
      offChange();
      offIntent();
      controller.dispose();
      controllerRef.current = null;
    };
    // The policy is applied below without recreating the controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, blockedReason]);

  const policyKey = JSON.stringify(policy);
  useEffect(() => {
    controllerRef.current?.setPolicy(policy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyKey]);

  const activate = useCallback((event: { isTrusted: boolean }) => controllerRef.current?.activate(event) ?? false, []);
  const deactivate = useCallback(() => controllerRef.current?.deactivate(), []);
  const tap = useCallback((command: VoiceCommand) => controllerRef.current?.tap(command) ?? false, []);
  const confirm = useCallback((event: { isTrusted: boolean }) => controllerRef.current?.confirm(event) ?? false, []);
  const dismiss = useCallback(() => controllerRef.current?.dismissConfirmation(), []);
  const setAppAudio = useCallback((playing: boolean) => controllerRef.current?.setAppAudio(playing), []);

  return { state, activate, deactivate, tap, confirm, dismiss, setAppAudio };
}
