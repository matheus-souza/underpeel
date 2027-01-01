/** The part of an engine node that underpeel reads. Field names follow the Figma REST API. */
import type { Interaction } from './prototype.ts';

export interface Box { x: number; y: number; width: number; height: number }
export interface Color { r: number; g: number; b: number; a: number }
export interface Alias { id: string }
/** A fill, a stroke or an effect. */
export interface Paint {
  visible?: boolean;
  opacity?: number;
  type?: string;
  color?: Partial<Color>;
  /** Image fill: which image. */
  imageRef?: string;
  boundVariables?: { color?: Alias };
  blendMode?: string;
  /** Image fill: FILL, FIT, TILE or STRETCH. */
  scaleMode?: string;
  /** The crop of an image fill. */
  imageTransform?: number[][];
  gradientStops?: { position: number; color: Color; boundVariables?: { color?: Alias } }[];
  /** In the box of the node, from 0 to 1: the center, or the start of a linear one, and the ends of its two axes. */
  gradientHandlePositions?: { x: number; y: number }[];
  /** Shadow and blur. */
  offset?: { x: number; y: number };
  radius?: number;
  spread?: number;
}
export interface TextStyle {
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  italic?: boolean;
  fontStyle?: string;
  lineHeightPx?: number;
  lineHeightUnit?: string;
  letterSpacing?: number;
  paragraphSpacing?: number;
  paragraphIndent?: number;
  textDecoration?: string;
  textCase?: string;
  textAlignHorizontal?: string;
  textAlignVertical?: string;
  textTruncation?: string;
  maxLines?: number;
  hyperlink?: { url?: string; nodeID?: string };
  opentypeFlags?: Record<string, number>;
  fills?: Paint[];
}
export interface DesignNode {
  id: string;
  name: string;
  type: string;
  /** Set on an instance: the name of its variant set, or else of its main component. Null when the file does not say. */
  component?: string | null;
  /** Set with `component`: the same for all variants of a component, different for two components with one name. */
  componentKey?: string;
  visible?: boolean;
  opacity?: number;
  absoluteBoundingBox?: Box | null;
  layoutMode?: string;
  layoutPositioning?: string;
  layoutWrap?: string;
  itemSpacing?: number;
  primaryAxisAlignItems?: string;
  counterAxisAlignContent?: string;
  counterAxisSpacing?: number;
  paddingTop?: number;
  paddingRight?: number;
  paddingBottom?: number;
  paddingLeft?: number;
  fills?: Paint[];
  strokes?: Paint[];
  strokeWeight?: number;
  effects?: Paint[];
  individualStrokeWeights?: { top: number; right: number; bottom: number; left: number };
  strokeAlign?: string;
  cornerRadius?: number;
  rectangleCornerRadii?: number[];
  blendMode?: string;
  rotation?: number;
  isMask?: boolean;
  counterAxisAlignItems?: string;
  layoutSizingHorizontal?: string;
  layoutSizingVertical?: string;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  gridColumnCount?: number;
  gridRowCount?: number;
  /** Text nodes. */
  characters?: string;
  style?: TextStyle;
  characterStyleOverrides?: number[];
  styleOverrideTable?: Record<string, TextStyle>;
  lineTypes?: string[];
  /** Ids of the variables that set a property: one alias, a list, or one for each corner. */
  boundVariables?: Record<string, Alias | Alias[] | Record<string, Alias>>;
  /** Ids of the named styles, by the property that uses them. */
  styles?: Record<string, string>;
  /** On an instance. The name of a property can end with `#` and an id. */
  componentProperties?: Record<string, { type: string; value: string | boolean | number }>;
  /** On a component or a set of variants. The engine gives neither the options nor the default of a variant. */
  componentPropertyDefinitions?: Record<string, { type: string; defaultValue?: string | boolean | number | null; preferredValues?: unknown[] }>;
  annotations?: { label?: string; properties?: { type: string }[] }[];
  devStatus?: { type?: string };
  clipsContent?: boolean;
  /**
   * What the engine says about its own answer. `unrepresented` names what it does not give, and `renderDiagnostics`
   * what its images leave out or show in another way.
   */
  _figlens?: {
    unrepresented?: { feature: string }[];
    renderDiagnostics?: { feature: string; state: string }[];
    prototype?: { interactions?: Interaction[]; truncated?: boolean };
  };
  children?: DesignNode[];
}

/** What an image of the engine does not show as Figma does in this layer, without its children. */
export const undrawn = (node: DesignNode): string[] => [...new Set((node['_figlens']?.renderDiagnostics ?? [])
  .map(({ feature, state }) => `${feature} ${state === 'skipped' ? 'not drawn' : 'approximate'}`))];
