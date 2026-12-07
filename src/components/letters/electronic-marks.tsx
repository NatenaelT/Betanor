"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import NextImage from "next/image";

const buttonClass = "rounded-md border border-[var(--betanor-border)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--betanor-navy)] hover:border-[var(--betanor-blue)]";
type MarkProps = { value: string; onChange: (value: string) => void };

function ElectronicSignaturePad({ value, onChange }: MarkProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const drawnImage = useRef("");

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || drawing.current || (value && value === drawnImage.current)) return;
    context.clearRect(0, 0, element.width, element.height);
    if (!value) return;
    const image = new Image();
    image.onload = () => context.drawImage(image, 0, 0, element.width, element.height);
    image.src = value;
    return () => { image.onload = null; };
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
    drawnImage.current = image;
    onChange(image);
  }

  function clear() {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (element && context) context.clearRect(0, 0, element.width, element.height);
    drawnImage.current = "";
    onChange("");
  }

  return <div className="min-w-0"><div className="overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white"><canvas ref={canvas} width={720} height={180} aria-label="Draw your electronic signature" className="block h-36 w-full touch-none cursor-crosshair sm:h-40" onPointerCancel={finish} onPointerDown={start} onPointerMove={move} onPointerUp={finish}/></div><div className="mt-2 flex items-center justify-between gap-3"><p className="text-xs text-[var(--betanor-muted)]">Draw with a mouse, trackpad, or touchscreen.</p><button type="button" className={buttonClass} onClick={clear}>Clear signature</button></div></div>;
}

function MarkImagePicker({ value, onChange, kind }: MarkProps & { kind: "signature" | "stamp" }) {
  const [error, setError] = useState("");

  async function readImage(file: File | undefined) {
    setError("");
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8_000_000) {
      setError("Choose a PNG, JPG, or WebP image smaller than 8 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, (kind === "signature" ? 480 : 400) / image.naturalWidth, (kind === "signature" ? 180 : 400) / image.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is unavailable.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL("image/png");
      if (png.length > 400_000) {
        setError(`Choose a smaller or simpler ${kind} image.`);
        return;
      }
      onChange(png);
    } catch {
      setError(`The ${kind} image could not be read.`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-3">
      <label className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-[var(--betanor-border)] bg-white px-3 text-sm font-semibold text-[var(--betanor-navy)] transition hover:border-[var(--betanor-blue)] focus-within:outline focus-within:outline-2">
        {value ? `Replace ${kind} image` : `Upload ${kind} image`}
        <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => {
          void readImage(event.target.files?.[0]);
          event.target.value = "";
        }}/>
      </label>
      {value ? <>
        <NextImage src={value} alt={`Current ${kind}`} width={160} height={80} unoptimized className="max-h-20 max-w-40 object-contain"/>
        <button type="button" className={buttonClass} onClick={() => { onChange(""); setError(""); }}>Remove {kind}</button>
      </> : <p className="text-xs text-[var(--betanor-muted)]">PNG, JPG, or WebP.</p>}
    </div>
    {error ? <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p> : null}
  </div>;
}

export function ElectronicSignaturePicker({ value, onChange }: MarkProps) {
  const [method, setMethod] = useState<"draw" | "upload">("draw");
  const [drawnValue, setDrawnValue] = useState("");
  const currentIsDrawn = value === drawnValue;

  return <fieldset className="min-w-0">
    <legend className="mb-2 text-sm font-semibold text-[var(--betanor-navy)]">Signature method</legend>
    <div className="mb-3 flex flex-wrap gap-4 text-sm">
      <label className="flex items-center gap-2"><input type="radio" name="signature_method" checked={method === "draw"} onChange={() => setMethod("draw")}/>Sign on screen</label>
      <label className="flex items-center gap-2"><input type="radio" name="signature_method" checked={method === "upload"} onChange={() => setMethod("upload")}/>Upload an image</label>
    </div>
    {method === "draw" ? <>
      {value && !currentIsDrawn ? <NextImage src={value} alt="Current signature" width={160} height={80} unoptimized className="mb-2 max-h-20 max-w-40 object-contain"/> : null}
      <ElectronicSignaturePad value={currentIsDrawn ? value : ""} onChange={(next) => { setDrawnValue(next); onChange(next); }}/>
    </> : <MarkImagePicker kind="signature" value={value} onChange={onChange}/>}
  </fieldset>;
}

export function OfficialStampPicker(props: MarkProps) {
  return <MarkImagePicker kind="stamp" {...props}/>;
}
