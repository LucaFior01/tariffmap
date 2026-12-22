// The world map on a canvas: colours, hovering, choosing, zooming and panning.
// Adapted from popmap (github.com/LucaFior01/popmap).

import { geoGraticule10, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { interpolateRgb, interpolateZoom } from "d3-interpolate";
import { adaptiveProjection, panBy, zoomAround, type Frame, type GeoView, type Point } from "./projection";

export interface Shape {
  code: string;
  feature: GeoPermissibleObjects;
}

/** The map's own colours, read from the CSS. */
export interface Palette {
  sea: string;
  graticule: string;
  border: string;
  highlight: string;
  noData: string;
  noDataLine: string;
}

export interface MapCallbacks {
  onHover: (code: string | null) => void;
  onSelect: (code: string | null) => void;
}

export const WORLD_VIEW: GeoView = { lon: 11, lat: 15, zoom: 1 };
const WHEEL_SPEED = 0.0022;
const KEY_PAN = 80;
const KEY_ZOOM = 1.6;
const TWEEN = 350;

const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export class WorldMap {
  readonly canvas = document.createElement("canvas");
  private readonly context: CanvasRenderingContext2D;
  private frame: Frame = { width: 1, height: 1 }; // the part no panel covers; the map is fitted to it
  private offset = 0; // where that part starts, from the canvas's left edge
  private ratio = 1;
  private view = WORLD_VIEW;
  private palette: Palette | null = null;
  private hatch: CanvasPattern | null = null;
  private outlines: Map<string, Path2D> | null = null; // for the current view
  private colours = new Map<string, string>(); // absent: no data
  private previous = new Map<string, string>();
  private tweenStart = Number.NEGATIVE_INFINITY;
  private hovered: string | null = null;
  private selected: string | null = null;
  private crosshair = false;
  private flight = 0; // number of the running flight; raising it stops the flight
  private request = 0;
  private readonly pointers = new Map<number, Point>();
  private travelled = 0; // pixels dragged since the pointer went down

  constructor(
    container: HTMLElement,
    private readonly shapes: readonly Shape[],
    private readonly callbacks: MapCallbacks,
    private readonly touchScrollsPage: () => boolean,
    private readonly covered: () => [number, number], // pixels under panels, left and right
  ) {
    const context = this.canvas.getContext("2d");
    if (context === null) throw new Error("This browser cannot draw on a canvas.");
    this.context = context;
    this.canvas.className = "map-canvas";
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    container.append(this.canvas);
    this.listen();
    new ResizeObserver(() => this.resize(container)).observe(container);
    this.resize(container);
  }

  setPalette(palette: Palette): void {
    this.palette = palette;
    this.hatch = this.makeHatch(palette);
    this.invalidate();
  }

  setColours(colours: Map<string, string>): void {
    const now = performance.now();
    this.previous = new Map([...this.colours.keys()].map((code) => [code, this.colourAt(code, now) ?? ""]));
    this.colours = colours;
    this.tweenStart = reducedMotion() ? Number.NEGATIVE_INFINITY : now;
    this.invalidate();
  }

  select(code: string | null): void {
    this.selected = code;
    this.invalidate();
  }

  zoomBy(factor: number): void {
    this.flyTo(zoomAround(this.view, this.frame, [this.frame.width / 2, this.frame.height / 2], factor), 350);
  }

  /** Fly along d3's smooth zoom path (van Wijk and Nuij 2003). */
  flyTo(target: GeoView, duration = 900): void {
    this.flight += 1;
    const flight = this.flight;
    const from = this.view;
    if (reducedMotion()) return this.setView(target);
    const turn = ((((target.lon - from.lon) % 360) + 540) % 360) - 180; // the short way round
    const path = interpolateZoom([from.lon, from.lat, 300 / from.zoom], [from.lon + turn, target.lat, 300 / target.zoom]);
    const start = performance.now();
    const step = (now: number): void => {
      if (flight !== this.flight) return;
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const [lon, lat, width] = path(easeInOut(t));
      this.setView({ lon: ((lon + 540) % 360) - 180, lat, zoom: 300 / width });
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private setView(view: GeoView): void {
    this.view = view;
    this.outlines = null;
    this.invalidate();
  }

  private listen(): void {
    const canvas = this.canvas;
    const pointOf = (event: MouseEvent): Point => [event.offsetX - this.offset, event.offsetY];
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        this.flight += 1;
        // A trackpad pinch arrives as a wheel event with Ctrl held, in smaller steps.
        const speed = event.ctrlKey ? WHEEL_SPEED * 4 : WHEEL_SPEED;
        const unit = event.deltaMode === 1 ? 30 : 1;
        this.setView(zoomAround(this.view, this.frame, pointOf(event), Math.exp(-event.deltaY * unit * speed)));
      },
      { passive: false },
    );
    canvas.addEventListener("pointerdown", (event) => {
      this.flight += 1;
      if (this.pointers.size === 0) this.travelled = 0;
      this.pointers.set(event.pointerId, pointOf(event));
      // On a phone one finger scrolls the page, and two move the map.
      if (event.pointerType !== "touch" || !this.touchScrollsPage()) canvas.setPointerCapture(event.pointerId);
    });
    const release = (event: PointerEvent): void => {
      this.pointers.delete(event.pointerId);
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("pointerleave", (event) => {
      if (event.pointerType === "mouse") this.hover(null);
    });
    canvas.addEventListener("pointermove", (event) => {
      const point = pointOf(event);
      const before = this.pointers.get(event.pointerId);
      if (before === undefined) {
        if (event.pointerType === "mouse") this.hover(this.countryAt(point));
        return;
      }
      this.pointers.set(event.pointerId, point);
      const [dx, dy] = [point[0] - before[0], point[1] - before[1]];
      this.travelled += Math.hypot(dx, dy);
      const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other !== undefined) {
        const distance = (p: Point): number => Math.hypot(p[0] - other[0], p[1] - other[1]);
        const middle: Point = [(point[0] + other[0]) / 2, (point[1] + other[1]) / 2];
        const zoomed = zoomAround(this.view, this.frame, middle, distance(point) / Math.max(1, distance(before)));
        this.setView(panBy(zoomed, this.frame, dx / 2, dy / 2));
      } else if (event.pointerType !== "touch" || !this.touchScrollsPage()) {
        this.setView(panBy(this.view, this.frame, dx, dy));
      }
    });
    canvas.addEventListener("click", (event) => {
      if (this.travelled < 5) this.callbacks.onSelect(this.countryAt(pointOf(event)));
    });
    canvas.addEventListener("dblclick", (event) => this.flyTo(zoomAround(this.view, this.frame, pointOf(event), 2), 300));
    canvas.addEventListener("keydown", (event) => {
      const moves: Record<string, Point> = {
        ArrowLeft: [KEY_PAN, 0],
        ArrowRight: [-KEY_PAN, 0],
        ArrowUp: [0, KEY_PAN],
        ArrowDown: [0, -KEY_PAN],
      };
      const move = moves[event.key];
      const middle: Point = [this.frame.width / 2, this.frame.height / 2];
      if (move !== undefined) this.setView(panBy(this.view, this.frame, ...move));
      else if (event.key === "+" || event.key === "=") this.zoomBy(KEY_ZOOM);
      else if (event.key === "-") this.zoomBy(1 / KEY_ZOOM);
      else if (event.key === "Enter") this.callbacks.onSelect(this.countryAt(middle));
      else return;
      event.preventDefault();
      this.crosshair = true;
      this.hover(this.countryAt(middle));
    });
    canvas.addEventListener("blur", () => {
      this.crosshair = false;
      this.hover(null);
      this.invalidate();
    });
  }

  private hover(code: string | null): void {
    if (code === this.hovered) return;
    this.hovered = code;
    this.canvas.style.cursor = code === null ? "" : "pointer";
    this.callbacks.onHover(code);
    this.invalidate();
  }

  private countryAt([x, y]: Point): string | null {
    let found: string | null = null;
    this.context.setTransform(this.ratio, 0, 0, this.ratio, this.offset * this.ratio, 0);
    for (const [code, outline] of this.currentOutlines()) {
      if (this.context.isPointInPath(outline, (x + this.offset) * this.ratio, y * this.ratio)) found = code;
    }
    return found;
  }

  private resize(container: HTMLElement): void {
    const box = container.getBoundingClientRect();
    const [width, height] = [Math.max(1, Math.round(box.width)), Math.max(1, Math.round(box.height))];
    const [left, right] = this.covered();
    this.offset = left;
    this.frame = { width: Math.max(1, width - left - right), height };
    this.ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(height * this.ratio);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.outlines = null;
    if (this.palette !== null) this.hatch = this.makeHatch(this.palette);
    this.draw();
  }

  private currentOutlines(): Map<string, Path2D> {
    if (this.outlines === null) {
      const projection = adaptiveProjection(this.view, this.frame);
      this.outlines = new Map(
        this.shapes.map(({ code, feature }) => {
          const outline = new Path2D();
          // d3 only calls moveTo, lineTo and closePath, which a Path2D has too.
          geoPath(projection, outline as unknown as CanvasRenderingContext2D)(feature);
          return [code, outline];
        }),
      );
    }
    return this.outlines;
  }

  private invalidate(): void {
    if (this.request !== 0) return;
    this.request = requestAnimationFrame(() => {
      this.request = 0;
      this.draw();
    });
  }

  private colourAt(code: string, now: number): string | undefined {
    const to = this.colours.get(code);
    const from = this.previous.get(code);
    const t = Math.min(1, (now - this.tweenStart) / TWEEN);
    if (to === undefined || !from || t >= 1) return to;
    return interpolateRgb(from, to)(easeInOut(Math.max(0, t)));
  }

  private makeHatch(palette: Palette): CanvasPattern | null {
    const tile = document.createElement("canvas");
    const size = Math.round(6 * this.ratio);
    tile.width = size;
    tile.height = size;
    const context = tile.getContext("2d");
    if (context === null) return null;
    context.fillStyle = palette.noData;
    context.fillRect(0, 0, size, size);
    context.strokeStyle = palette.noDataLine;
    context.lineWidth = size / 6;
    context.beginPath();
    context.moveTo(-1, size + 1);
    context.lineTo(size + 1, -1);
    context.stroke();
    const pattern = this.context.createPattern(tile, "repeat");
    pattern?.setTransform(new DOMMatrix([1 / this.ratio, 0, 0, 1 / this.ratio, 0, 0]));
    return pattern;
  }

  private draw(): void {
    const { context, palette, frame } = this;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.setTransform(this.ratio, 0, 0, this.ratio, this.offset * this.ratio, 0);
    if (palette === null) return;
    const now = performance.now();
    // Long edges must curve, so the sea and the grid are drawn with d3's resampling.
    const path = geoPath(adaptiveProjection(this.view, frame).precision(0.5), context);
    context.beginPath();
    path({ type: "Sphere" });
    context.fillStyle = palette.sea;
    context.fill();
    context.beginPath();
    path(geoGraticule10());
    context.strokeStyle = palette.graticule;
    context.lineWidth = 0.6;
    context.stroke();

    const outlines = this.currentOutlines();
    context.strokeStyle = palette.border;
    context.lineWidth = Math.min(1.6, 0.5 + this.view.zoom / 6);
    for (const [code, outline] of outlines) {
      context.fillStyle = this.colourAt(code, now) ?? this.hatch ?? palette.noData;
      context.fill(outline);
      context.stroke(outline);
    }
    context.strokeStyle = palette.highlight;
    for (const [code, width] of [
      [this.hovered, 1.4],
      [this.selected, 2.2],
    ] as const) {
      const outline = code === null ? undefined : outlines.get(code);
      if (outline === undefined) continue;
      context.lineWidth = width;
      context.stroke(outline);
    }
    if (this.crosshair) {
      const [x, y] = [frame.width / 2, frame.height / 2];
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(x - 10, y);
      context.lineTo(x + 10, y);
      context.moveTo(x, y - 10);
      context.lineTo(x, y + 10);
      context.stroke();
    }
    if (now - this.tweenStart < TWEEN) this.invalidate();
  }
}
