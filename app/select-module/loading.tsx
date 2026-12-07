import React from "react";

// Same night-blue scene as the page, so nothing flashes white while modules load.
export default function SelectModuleLoading() {
  return (
    <div className="m3d flex w-full items-center justify-center" aria-busy="true" aria-label="Loading modules">
      <div className="m3d-stars" aria-hidden />
      <div className="relative flex h-[300px] items-end justify-center gap-6">
        {[110, 150, 90, 170, 120, 140, 100].map((h, i) => (
          <div key={i} className="m3d-ghost" style={{ height: h, animationDelay: `${i * 120}ms` }} />
        ))}
      </div>
    </div>
  );
}
