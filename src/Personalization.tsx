import React, { useState, useEffect, useRef } from "react";
export function DisplayPreferences() {
  useEffect(() => {
    let active = true;
    let generation = 0;
    const refresh = () => {
      const request = ++generation;
      return void window.ember2
        .call("displaySettings")
        .then((p) => {
          if (!active || request !== generation) return;
          document.documentElement.dataset.motion = p.reduceMotion
            ? "reduced"
            : "";
          document.documentElement.dataset.contrast = p.highContrast
            ? "high"
            : "";
        })
        .catch(() => {});
    };
    refresh();
    const off = window.ember2.subscribe(refresh);
    return () => {
      active = false;
      off();
    };
  }, []);
  return null;
}
