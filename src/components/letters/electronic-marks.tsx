"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import NextImage from "next/image";

const buttonClass = "rounded-md border border-[var(--betanor-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--betanor-navy)] hover:border-[var(--betanor-blue)]";

export function ElectronicSignaturePad({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    context.clearRect(0, 0, element.width, element.height);
    if (!value) return;
    const image = new Image();
    image.onload = () => context.drawImage(image, 0, 0, element.width, element.height);
    image.src = value;
  }, [value]);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const element = canvas.current;
    const rect = element?.getBoundingClientRect();
    if (!element || !rect) return null;
    return { x: (event.clientX - rect.left) * element.width / rect.width, y: (event.clientY - rect.top) * element.height / rect.height };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    const element = canvas.current;
    const context = element?.getContext("2d");
    const location = point(event);
    if (!element || !context || !location) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    drawing.current = true;
    context.strokeStyle = "#123461";
    context.lineWidth = 5;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(location.x, location.y);
    context.lineTo(location.x + 0.1, location.y + 0.1);
    context.stroke();
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const context = canvas.current?.getContext("2d");
    const location = point(event);
    if (!context || !location) return;
    context.lineTo(location.x, location.y);
    context.stroke();
  }

  function finish() {
    if (!drawing.current) return;
    drawing.current = false;
    const image = canvas.current?.toDataURL("image/png") ?? "";
    onChange(image);
  }

  function clear() {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (element && context) context.clearRect(0, 0, element.width, element.height);
    onChange("");
  }

  return <div className="min-w-0"><div className="overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white"><canvas ref={canvas} width={720} height={180} aria-label="Draw your electronic signature" className="block h-36 w-full touch-none cursor-crosshair sm:h-40" onPointerCancel={finish} onPointerDown={start} onPointerMove={move} onPointerUp={finish}/></div><div className="mt-2 flex items-center justify-between gap-3"><p className="text-xs text-[var(--betanor-muted)]">Draw with a mouse, trackpad, or touchscreen.</p><button type="button" className={buttonClass} onClick={clear}>Clear signature</button></div></div>;
}

export function OfficialStampPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [error, setError] = useState("");

  function readStamp(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 8_000_000) {
      setError("Choose an image smaller than 8 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError("The stamp image could not be read.");
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => setError("Choose a valid PNG, JPG, or WebP stamp image.");
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 720;
        canvas.height = 480;
        const context = canvas.getContext("2d");
        if (!context) { setError("The stamp image could not be prepared."); return; }
        const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
        const width = image.width * scale;
        const height = image.height * scale;
        context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
        const png = canvas.toDataURL("image/png");
        if (png.length > 400_000) { setError("Use a smaller or simpler stamp image (under 300 KB after conversion)."); return; }
        onChange(png);
      };
      image.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  }

  return <div className="min-w-0"><div className="flex flex-wrap items-center gap-3"><label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-semibold text-[var(--betanor-navy)] transition hover:border-[var(--betanor-blue)]">{value ? "Replace stamp image" : "Upload stamp image"}<input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => readStamp(event.target.files?.[0])}/></label>{value ? <><NextImage src={value} alt="Electronic stamp preview" width={160} height={80} unoptimized className="max-h-20 max-w-40 object-contain"/><button type="button" className={buttonClass} onClick={() => { onChange(""); setError(""); }}>Remove stamp</button></> : <p className="text-xs text-[var(--betanor-muted)]">PNG, JPG, or WebP. It will be embedded on the final letter.</p>}</div>{error ? <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p> : null}</div>;
}
