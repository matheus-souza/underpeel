/** The part of an engine node that underpeel reads. Field names follow the Figma REST API. */
export interface Box { x: number; y: number; width: number; height: number }
export interface Paint { visible?: boolean; opacity?: number }
export interface DesignNode {
  id: string;
  name: string;
  type: string;
  /** Set on an instance: the name of its variant set, or else of its main component. Null when the file does not say. */
  component?: string | null;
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
  children?: DesignNode[];
}
