import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

const MeshMeasurementContext = createContext(false);

export function MeshMeasurementProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    setEnabled(false);
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() !== "m" || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable=false])")) return;
      event.preventDefault();
      setEnabled((value) => !value);
    };
    const targets = window.parent === window ? [window] : [window, window.parent];
    targets.forEach((target) => target.addEventListener("keydown", handleKeyDown));
    return () => targets.forEach((target) => target.removeEventListener("keydown", handleKeyDown));
  }, [active]);

  return <MeshMeasurementContext.Provider value={active && enabled}>{children}</MeshMeasurementContext.Provider>;
}

export function useMeshMeasurement() {
  return useContext(MeshMeasurementContext);
}
