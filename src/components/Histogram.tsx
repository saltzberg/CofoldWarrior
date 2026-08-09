import { useEffect, useMemo, useRef, useState } from "react";
import type { DistributionPoint } from "../domain/types";
import { useElementSize } from "../hooks/useElementSize";

const COLORS = ["#3264c8", "#d45f36", "#27926f", "#9052b8", "#c39a22", "#c94768"];

export type DistributionRepresentation = "histogram" | "box" | "rug";
export type DistributionColor = "method" | "single";

interface HistogramProps {
  points: DistributionPoint[];
  methods: string[];
  label: string;
  representation: DistributionRepresentation;
  colorMode: DistributionColor;
}

function quantile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

export function Histogram({
  points,
  methods,
  label,
  representation,
  colorMode,
}: HistogramProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const size = useElementSize(container);
  const extent = useMemo(() => {
    if (points.length === 0) return { minimum: 0, maximum: 1 };
    let minimum = Number.POSITIVE_INFINITY;
    let maximum = Number.NEGATIVE_INFINITY;
    for (const point of points) {
      if (point.value < minimum) minimum = point.value;
      if (point.value > maximum) maximum = point.value;
    }
    if (minimum === maximum) maximum = minimum + 1;
    return { minimum, maximum };
  }, [points]);
  const methodIndex = useMemo(
    () => new Map(methods.map((method, index) => [method, index])),
    [methods],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width < 2 || size.height < 2) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.floor(size.width * pixelRatio);
    canvas.height = Math.floor(size.height * pixelRatio);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    context.fillStyle = "#f8f8f8";
    context.fillRect(0, 0, size.width, size.height);

    const padding = { top: 10, right: 12, bottom: 26, left: 38 };
    const innerWidth = size.width - padding.left - padding.right;
    const innerHeight = size.height - padding.top - padding.bottom;
    const scaleX = (value: number) =>
      padding.left +
      ((value - extent.minimum) / (extent.maximum - extent.minimum || 1)) * innerWidth;

    context.strokeStyle = "#d9d9d9";
    context.beginPath();
    context.moveTo(padding.left, padding.top + innerHeight + 0.5);
    context.lineTo(padding.left + innerWidth, padding.top + innerHeight + 0.5);
    context.stroke();

    if (points.length > 0 && representation === "histogram") {
      const binCount = 32;
      const bins = Array.from({ length: binCount }, () =>
        Array.from({ length: methods.length }, () => 0),
      );
      for (const point of points) {
        const bin = Math.min(
          binCount - 1,
          Math.max(
            0,
            Math.floor(
              ((point.value - extent.minimum) / (extent.maximum - extent.minimum || 1)) *
                binCount,
            ),
          ),
        );
        const group = colorMode === "method" ? (methodIndex.get(point.method) ?? 0) : 0;
        bins[bin][group] += 1;
      }
      const totals = bins.map((bin) => bin.reduce((sum, value) => sum + value, 0));
      const maximum = Math.max(1, ...totals);
      const barWidth = innerWidth / binCount;
      bins.forEach((bin, binIndex) => {
        let stack = 0;
        const groupCount = colorMode === "method" ? methods.length : 1;
        for (let group = 0; group < groupCount; group += 1) {
          const height = (bin[group] / maximum) * innerHeight;
          context.fillStyle = colorMode === "method" ? COLORS[group % COLORS.length] : "#3264c8";
          context.globalAlpha = 0.82;
          context.fillRect(
            padding.left + binIndex * barWidth + 0.5,
            padding.top + innerHeight - stack - height,
            Math.max(1, barWidth - 1),
            height,
          );
          stack += height;
        }
      });
      context.globalAlpha = 1;
    } else if (points.length > 0 && representation === "rug") {
      const stride = Math.max(1, Math.floor(points.length / 25000));
      context.globalAlpha = points.length > 10000 ? 0.2 : 0.45;
      for (let index = 0; index < points.length; index += stride) {
        const point = points[index];
        const x = scaleX(point.value);
        const group = methodIndex.get(point.method) ?? 0;
        const band = colorMode === "method" ? group : index % 7;
        const y = padding.top + ((band + 0.5) / (colorMode === "method" ? methods.length : 7)) * innerHeight;
        context.strokeStyle = colorMode === "method" ? COLORS[group % COLORS.length] : "#3264c8";
        context.beginPath();
        context.moveTo(x, y - 4);
        context.lineTo(x, y + 4);
        context.stroke();
      }
      context.globalAlpha = 1;
    } else if (points.length > 0) {
      const groups =
        colorMode === "method"
          ? methods.map((method) => ({
              method,
              values: points
                .filter((point) => point.method === method)
                .map((point) => point.value)
                .sort((a, b) => a - b),
            }))
          : [
              {
                method: "all",
                values: points.map((point) => point.value).sort((a, b) => a - b),
              },
            ];
      const rowHeight = innerHeight / Math.max(1, groups.length);
      groups.forEach((group, index) => {
        if (group.values.length === 0) return;
        const y = padding.top + rowHeight * (index + 0.5);
        const minimum = group.values[0];
        const q1 = quantile(group.values, 0.25);
        const median = quantile(group.values, 0.5);
        const q3 = quantile(group.values, 0.75);
        const maximum = group.values.at(-1)!;
        const color = colorMode === "method" ? COLORS[index % COLORS.length] : "#3264c8";
        context.strokeStyle = color;
        context.fillStyle = `${color}33`;
        context.beginPath();
        context.moveTo(scaleX(minimum), y);
        context.lineTo(scaleX(maximum), y);
        context.stroke();
        context.fillRect(scaleX(q1), y - 6, Math.max(1, scaleX(q3) - scaleX(q1)), 12);
        context.strokeRect(scaleX(q1), y - 6, Math.max(1, scaleX(q3) - scaleX(q1)), 12);
        context.beginPath();
        context.moveTo(scaleX(median), y - 7);
        context.lineTo(scaleX(median), y + 7);
        context.stroke();
      });
    }

    context.fillStyle = "#555";
    context.font = "10px Segoe UI, sans-serif";
    context.textAlign = "left";
    context.fillText(extent.minimum.toFixed(2), padding.left, size.height - 9);
    context.textAlign = "right";
    context.fillText(extent.maximum.toFixed(2), size.width - padding.right, size.height - 9);
    context.textAlign = "center";
    context.fillText(label, padding.left + innerWidth / 2, size.height - 1);
  }, [
    colorMode,
    extent.maximum,
    extent.minimum,
    label,
    methodIndex,
    methods,
    points,
    representation,
    size.height,
    size.width,
  ]);

  return (
    <div className="distribution-canvas" ref={setContainer}>
      <canvas aria-label={`${representation} of ${label}`} ref={canvasRef} role="img" />
    </div>
  );
}
