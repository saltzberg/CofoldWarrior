import { useEffect, useMemo, useRef, useState } from "react";
import type { PlotPoint } from "../domain/types";
import { useElementSize } from "../hooks/useElementSize";

const COLORS = ["#3264c8", "#d45f36", "#27926f", "#9052b8", "#c39a22", "#c94768"];
const PADDING = { top: 10, right: 12, bottom: 30, left: 48 };

export type ScatterRepresentation = "points" | "density";
export type ScatterColor = "method" | "system" | "x" | "y" | "single";
export type ScatterSize = "fixed" | "x" | "y";
export type ScatterRange = "full" | "p99";

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface ScatterPlotProps {
  points: PlotPoint[];
  methods: string[];
  selectedModelId: string | null;
  xLabel: string;
  yLabel: string;
  representation: ScatterRepresentation;
  colorMode: ScatterColor;
  sizeMode: ScatterSize;
  rangeMode: ScatterRange;
  onSelect: (modelId: string, systemId: string) => void;
}

function quantile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  const index = Math.min(values.length - 1, Math.max(0, Math.floor(percentile * values.length)));
  return values[index];
}

function findBounds(points: PlotPoint[], rangeMode: ScatterRange): Bounds {
  if (points.length === 0) return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
  const stride = Math.max(1, Math.floor(points.length / 20000));
  const xs: number[] = [];
  const ys: number[] = [];
  for (let index = 0; index < points.length; index += stride) {
    xs.push(points[index].x);
    ys.push(points[index].y);
  }
  let minX = Math.min(...xs);
  let minY = Math.min(...ys);
  let maxX = rangeMode === "p99" ? quantile(xs, 0.99) : Math.max(...xs);
  let maxY = rangeMode === "p99" ? quantile(ys, 0.99) : Math.max(...ys);
  if (minX === maxX) {
    minX -= 0.5;
    maxX += 0.5;
  }
  if (minY === maxY) {
    minY -= 0.5;
    maxY += 0.5;
  }
  return { minX, maxX, minY, maxY };
}

function formatTick(value: number): string {
  const absolute = Math.abs(value);
  if ((absolute > 0 && absolute < 0.01) || absolute >= 10000) return value.toExponential(1);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function systemColor(systemId: string): string {
  let hash = 0;
  for (let index = 0; index < systemId.length; index += 1) {
    hash = (hash * 31 + systemId.charCodeAt(index)) | 0;
  }
  return `hsl(${Math.abs(hash) % 360} 58% 48%)`;
}

function gradientColor(value: number, minimum: number, maximum: number): string {
  const ratio = Math.min(1, Math.max(0, (value - minimum) / (maximum - minimum || 1)));
  const hue = 218 - ratio * 210;
  return `hsl(${hue} 68% 48%)`;
}

function drawHexagon(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
) {
  context.beginPath();
  for (let side = 0; side < 6; side += 1) {
    const angle = (Math.PI / 3) * side;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (side === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
}

export function ScatterPlot({
  points,
  methods,
  selectedModelId,
  xLabel,
  yLabel,
  representation,
  colorMode,
  sizeMode,
  rangeMode,
  onSelect,
}: ScatterPlotProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const size = useElementSize(container);
  const bounds = useMemo(() => findBounds(points, rangeMode), [points, rangeMode]);
  const methodColors = useMemo(
    () => new Map(methods.map((method, index) => [method, COLORS[index % COLORS.length]])),
    [methods],
  );

  const toScreen = (point: PlotPoint) => {
    const innerWidth = Math.max(1, size.width - PADDING.left - PADDING.right);
    const innerHeight = Math.max(1, size.height - PADDING.top - PADDING.bottom);
    return {
      x:
        PADDING.left +
        ((point.x - bounds.minX) / (bounds.maxX - bounds.minX)) * innerWidth,
      y:
        PADDING.top +
        (1 - (point.y - bounds.minY) / (bounds.maxY - bounds.minY)) * innerHeight,
    };
  };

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

    const innerWidth = size.width - PADDING.left - PADDING.right;
    const innerHeight = size.height - PADDING.top - PADDING.bottom;
    context.strokeStyle = "#dedede";
    context.lineWidth = 1;
    context.fillStyle = "#626262";
    context.font = "10px Segoe UI, sans-serif";

    for (let index = 0; index <= 4; index += 1) {
      const ratio = index / 4;
      const x = PADDING.left + innerWidth * ratio;
      const y = PADDING.top + innerHeight * ratio;
      context.beginPath();
      context.moveTo(x, PADDING.top);
      context.lineTo(x, PADDING.top + innerHeight);
      context.moveTo(PADDING.left, y);
      context.lineTo(PADDING.left + innerWidth, y);
      context.stroke();
      context.textAlign = "center";
      context.fillText(
        formatTick(bounds.minX + (bounds.maxX - bounds.minX) * ratio),
        x,
        size.height - 15,
      );
      context.textAlign = "right";
      context.fillText(
        formatTick(bounds.maxY - (bounds.maxY - bounds.minY) * ratio),
        PADDING.left - 6,
        y + 3,
      );
    }

    const visiblePoints = points.filter(
      (point) =>
        point.x >= bounds.minX &&
        point.x <= bounds.maxX &&
        point.y >= bounds.minY &&
        point.y <= bounds.maxY,
    );

    if (representation === "density") {
      const cellSize = 8;
      const bins = new Map<string, { x: number; y: number; count: number }>();
      for (const point of visiblePoints) {
        const position = toScreen(point);
        const gx = Math.round(position.x / cellSize);
        const gy = Math.round(position.y / (cellSize * 0.86));
        const key = `${gx}:${gy}`;
        const current = bins.get(key);
        if (current) current.count += 1;
        else bins.set(key, { x: gx * cellSize, y: gy * cellSize * 0.86, count: 1 });
      }
      const maximum = Math.max(1, ...Array.from(bins.values(), (bin) => bin.count));
      for (const bin of bins.values()) {
        const strength = Math.log1p(bin.count) / Math.log1p(maximum);
        context.fillStyle = `rgba(32, 83, 166, ${0.14 + strength * 0.82})`;
        drawHexagon(context, bin.x, bin.y, 4.5);
        context.fill();
      }
    } else {
      context.globalAlpha = visiblePoints.length > 30000 ? 0.44 : 0.66;
      for (const point of visiblePoints) {
        const position = toScreen(point);
        const valueForSize = sizeMode === "x" ? point.x : sizeMode === "y" ? point.y : 0;
        const minimumForSize = sizeMode === "x" ? bounds.minX : bounds.minY;
        const maximumForSize = sizeMode === "x" ? bounds.maxX : bounds.maxY;
        const radius =
          sizeMode === "fixed"
            ? 1.35
            : 1 + 2.6 * ((valueForSize - minimumForSize) / (maximumForSize - minimumForSize || 1));
        context.fillStyle =
          colorMode === "method"
            ? (methodColors.get(point.method) ?? "#56606f")
            : colorMode === "system"
              ? systemColor(point.systemId)
              : colorMode === "x"
                ? gradientColor(point.x, bounds.minX, bounds.maxX)
                : colorMode === "y"
                  ? gradientColor(point.y, bounds.minY, bounds.maxY)
                  : "#3264c8";
        if (radius <= 1.5) {
          context.fillRect(position.x - radius, position.y - radius, radius * 2, radius * 2);
        } else {
          context.beginPath();
          context.arc(position.x, position.y, radius, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;
    }

    const selected = selectedModelId
      ? visiblePoints.find((point) => point.modelId === selectedModelId)
      : undefined;
    if (selected) {
      const position = toScreen(selected);
      context.beginPath();
      context.arc(position.x, position.y, 6, 0, Math.PI * 2);
      context.strokeStyle = "#d7191c";
      context.lineWidth = 2;
      context.stroke();
    }

    context.fillStyle = "#343434";
    context.font = "10px Segoe UI, sans-serif";
    context.textAlign = "center";
    context.fillText(xLabel, PADDING.left + innerWidth / 2, size.height - 2);
    context.save();
    context.translate(11, PADDING.top + innerHeight / 2);
    context.rotate(-Math.PI / 2);
    context.fillText(yLabel, 0, 0);
    context.restore();
  }, [
    bounds,
    colorMode,
    methodColors,
    points,
    rangeMode,
    representation,
    selectedModelId,
    size.height,
    size.width,
    sizeMode,
    xLabel,
    yLabel,
  ]);

  function handleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    if (points.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const clickX = event.clientX - rect.left;
    const clickY = event.clientY - rect.top;
    let closest: PlotPoint | null = null;
    let closestDistance = 14 * 14;
    for (const point of points) {
      if (
        point.x < bounds.minX ||
        point.x > bounds.maxX ||
        point.y < bounds.minY ||
        point.y > bounds.maxY
      ) {
        continue;
      }
      const position = toScreen(point);
      const distance = (position.x - clickX) ** 2 + (position.y - clickY) ** 2;
      if (distance < closestDistance) {
        closest = point;
        closestDistance = distance;
      }
    }
    if (closest) onSelect(closest.modelId, closest.systemId);
  }

  return (
    <div className="plot-frame" ref={setContainer}>
      <canvas
        aria-label={`${xLabel} versus ${yLabel}`}
        className="plot-canvas"
        onClick={handleClick}
        ref={canvasRef}
        role="img"
      />
    </div>
  );
}
