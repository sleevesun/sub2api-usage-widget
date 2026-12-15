import { runningInTauriSync, startWindowResize } from "./tauriBridge.js";

const directions = ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"];

export default function WindowResizeHandles() {
  return (
    <div className="panel-resize-handles" aria-hidden="true">
      {directions.map((direction) => (
        <div key={direction} className="panel-resize-target" data-resize-direction={direction}
          title="拖动调整窗口大小"
          onPointerDown={(event) => {
            if (event.button !== 0 || !runningInTauriSync()) return;
            event.preventDefault();
            event.stopPropagation();
            void startWindowResize(direction).catch((error) => console.error("[window] resize failed:", error));
          }}
        />
      ))}
    </div>
  );
}
