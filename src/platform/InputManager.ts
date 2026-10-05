import { neutralInput, type Button, type InputFrame } from '../types';

export const INPUT_ACTIONS = ['LEFT', 'RIGHT', 'UP', 'DOWN', 'LP', 'MP', 'HP', 'LK', 'MK', 'HK', 'THROW', 'SPECIAL', 'SUPER', 'TAUNT'] as const;
export type InputAction = typeof INPUT_ACTIONS[number];
export type PlayerIndex = 0 | 1;
export type KeyboardBindings = Record<InputAction, string>;
export type PadBindings = Record<Button, number>;
const BUTTONS: Button[] = ['LP', 'MP', 'HP', 'LK', 'MK', 'HK', 'THROW', 'SPECIAL', 'SUPER', 'TAUNT'];
const STORAGE_KEY = 'neon-rivals.controls.v1';
export const DEFAULT_KEYBOARD: readonly KeyboardBindings[] = [
  { LEFT:'KeyA', RIGHT:'KeyD', UP:'KeyW', DOWN:'KeyS', LP:'KeyU', MP:'KeyI', HP:'KeyO', LK:'KeyJ', MK:'KeyK', HK:'KeyL', THROW:'KeyH', SPECIAL:'KeyE', SUPER:'KeyQ', TAUNT:'KeyT' },
  { LEFT:'ArrowLeft', RIGHT:'ArrowRight', UP:'ArrowUp', DOWN:'ArrowDown', LP:'Numpad7', MP:'Numpad8', HP:'Numpad9', LK:'Numpad4', MK:'Numpad5', HK:'Numpad6', THROW:'Numpad0', SPECIAL:'Numpad1', SUPER:'Numpad2', TAUNT:'NumpadDecimal' },
];
export const DEFAULT_GAMEPAD: PadBindings = { LP:2, MP:3, HP:5, LK:0, MK:1, HK:7, THROW:4, SPECIAL:6, SUPER:10, TAUNT:11 };

/** Opposing digital directions are neutral. Analog input uses a deliberate dead zone. */
export function resolveDirections(left:boolean, right:boolean, up:boolean, down:boolean): {x:number;y:number} {
  return { x:Number(right)-Number(left), y:Number(up)-Number(down) };
}
export function axisDirection(value:number, deadZone=0.38): number {
  return Number.isFinite(value) && Math.abs(value) > deadZone ? Math.sign(value) : 0;
}
export function keyLabel(code:string):string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ').replace('Arrow', '').replace('Space', 'Spacebar');
}

/** Edge events live until a simulation tick consumes them, independent of rendering FPS. */
export class InputManager {
  readonly mappings: [KeyboardBindings, KeyboardBindings] = [{...DEFAULT_KEYBOARD[0]}, {...DEFAULT_KEYBOARD[1]}];
  readonly gamepadMappings: [PadBindings, PadBindings] = [{...DEFAULT_GAMEPAD}, {...DEFAULT_GAMEPAD}];
  readonly gamepadAssignments: [number|null, number|null] = [null, null];
  enabled = false;
  private keys = new Set<string>();
  private pending: [Set<Button>, Set<Button>] = [new Set(), new Set()];
  private padHeld: [Set<Button>, Set<Button>] = [new Set(), new Set()];
  private directionTap: [{x:number;y:number}|null, {x:number;y:number}|null] = [null,null];
  private histories: [string[], string[]] = [[], []];
  private lastDirection = [5,5];
  private padSystem = new Map<number,{pause:boolean;reset:boolean}>();
  private flags = {pause:false, reset:false, debug:false};
  private destroyed = false;

  constructor() {
    this.restore();
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDown);
      window.addEventListener('keyup', this.onKeyUp);
      window.addEventListener('blur', this.onBlur);
      window.addEventListener('gamepaddisconnected', this.onPadDisconnected);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  setEnabled(value:boolean):void {
    if (this.enabled === value) return;
    this.enabled = value;
    this.flush();
    this.flags = {pause:false, reset:false, debug:false};
  }

  private isEditing(event:KeyboardEvent):boolean {
    const target = event.target as HTMLElement|null;
    return !!target && (['INPUT','TEXTAREA','SELECT'].includes(target.tagName) || target.isContentEditable);
  }
  private isMapped(code:string):boolean {
    return INPUT_ACTIONS.some(action => this.mappings[0][action] === code || this.mappings[1][action] === code);
  }
  private onKeyDown = (event:KeyboardEvent):void => {
    if (!this.enabled || this.destroyed || this.isEditing(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.isMapped(event.code) || ['Escape','KeyR','F3'].includes(event.code)) event.preventDefault();
    if (event.repeat || this.keys.has(event.code)) return;
    this.keys.add(event.code);
    if (event.code === 'Escape') this.flags.pause = true;
    if (event.code === 'KeyR') this.flags.reset = true;
    if (event.code === 'F3') this.flags.debug = true;
    for (const player of [0,1] as const) {
      for (const button of BUTTONS) if (this.mappings[player][button] === event.code) this.pending[player].add(button);
      const direction = this.keyboardDirection(player);
      if (direction.x || direction.y) this.directionTap[player] = direction;
    }
  };
  private onKeyUp = (event:KeyboardEvent):void => {
    // Key releases must clear even if focus moved into a text field after keydown.
    this.keys.delete(event.code);
    if (this.enabled && !this.isEditing(event) && this.isMapped(event.code)) event.preventDefault();
  };
  private onBlur = ():void => {
    this.flush();
    if (this.enabled) this.flags.pause = true;
  };
  private onVisibility = ():void => { if (document.hidden) this.onBlur(); };
  private onPadDisconnected = (event:GamepadEvent):void => {
    this.padSystem.delete(event.gamepad.index);
    this.padHeld[0].clear();
    this.padHeld[1].clear();
    if (this.enabled) this.flags.pause = true;
  };

  private keyboardDirection(player:PlayerIndex):{x:number;y:number} {
    const binding = this.mappings[player];
    return resolveDirections(this.keys.has(binding.LEFT),this.keys.has(binding.RIGHT),this.keys.has(binding.UP),this.keys.has(binding.DOWN));
  }
  private pads():Gamepad[] {
    try {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
      return Array.from(navigator.getGamepads()).filter((pad):pad is Gamepad => !!pad && pad.connected);
    } catch { return []; }
  }
  private getPad(player:PlayerIndex):Gamepad|undefined {
    const assignment = this.gamepadAssignments[player];
    if (assignment === -1) return undefined;
    const pads = this.pads();
    if (assignment !== null) return pads.find(pad => pad.index === assignment);
    // Reserve an explicitly assigned controller before filling automatic slots.
    const reserved = this.gamepadAssignments.filter(index => index !== null && index >= 0);
    const available = pads.filter(pad => !reserved.includes(pad.index));
    const slot = player === 1 && this.gamepadAssignments[0] === null ? 1 : 0;
    return available[slot];
  }
  private padButton(pad:Gamepad|undefined,index:number):boolean {
    const button = pad?.buttons[index];
    return !!button && (button.pressed || button.value > 0.5);
  }

  sample(player:PlayerIndex):InputFrame {
    if (!this.enabled || this.destroyed) return neutralInput();
    let {x,y} = this.keyboardDirection(player);
    const tap = this.directionTap[player];
    // A complete key tap between ticks still contributes one directional frame.
    const binding = this.mappings[player];
    const anyDirectionHeld = [binding.LEFT,binding.RIGHT,binding.UP,binding.DOWN].some(code=>this.keys.has(code));
    if (tap && !x && !y && !anyDirectionHeld) ({x,y} = tap);
    this.directionTap[player] = null;
    const pad = this.getPad(player);
    if (pad) {
      const digital = resolveDirections(this.padButton(pad,14),this.padButton(pad,15),this.padButton(pad,12),this.padButton(pad,13));
      const px = digital.x || axisDirection(pad.axes[0] ?? 0);
      const py = digital.y || -axisDirection(pad.axes[1] ?? 0);
      x = Math.sign(x+px); y = Math.sign(y+py);
    }
    const held:Button[] = [];
    const pressed = new Set(this.pending[player]);
    this.pending[player].clear();
    const previousPad = this.padHeld[player];
    const nextPad = new Set<Button>();
    for (const button of BUTTONS) {
      const down = this.padButton(pad,this.gamepadMappings[player][button]);
      if (down) {
        nextPad.add(button);
        if (!previousPad.has(button)) pressed.add(button);
      }
      if (this.keys.has(this.mappings[player][button]) || down) held.push(button);
    }
    this.padHeld[player] = nextPad;
    const frame = {x,y,pressed:Array.from(pressed),held};
    this.recordHistory(player,frame);
    return frame;
  }

  private recordHistory(player:PlayerIndex,frame:InputFrame):void {
    const direction = (frame.y+1)*3+frame.x+2;
    if (direction === this.lastDirection[player] && frame.pressed.length === 0) return;
    this.lastDirection[player] = direction;
    if (direction === 5 && frame.pressed.length === 0) return;
    const arrows = ['','↙','↓','↘','←','•','→','↖','↑','↗'];
    const label = `${direction === 5 ? '' : arrows[direction]} ${frame.pressed.join('+')}`.trim();
    if (label) this.histories[player].unshift(label);
    this.histories[player].length = Math.min(this.histories[player].length,12);
  }
  getHistory(player:PlayerIndex):string[] { return [...this.histories[player]]; }
  private pollPadSystem():void {
    if (!this.enabled) return;
    for (const pad of this.pads()) {
      const next = {pause:this.padButton(pad,9),reset:this.padButton(pad,8)};
      const old = this.padSystem.get(pad.index);
      if (next.pause && !old?.pause) this.flags.pause = true;
      if (next.reset && !old?.reset) this.flags.reset = true;
      this.padSystem.set(pad.index,next);
    }
  }
  consumePause():boolean { this.pollPadSystem(); const value=this.flags.pause; this.flags.pause=false; return value; }
  consumeReset():boolean { this.pollPadSystem(); const value=this.flags.reset; this.flags.reset=false; return value; }
  consumeDebug():boolean { const value=this.flags.debug; this.flags.debug=false; return value; }

  getBindings(player:PlayerIndex):Record<string,string> { return {...this.mappings[player]}; }
  getGamepadBindings(player:PlayerIndex):PadBindings { return {...this.gamepadMappings[player]}; }
  setBinding(player:PlayerIndex,action:string,code:string):void {
    const normalized = action.toUpperCase() as InputAction;
    if (!INPUT_ACTIONS.includes(normalized) || !code || ['Escape','KeyR','F3'].includes(code)) return;
    const old = this.mappings[player][normalized];
    const duplicate = INPUT_ACTIONS.find(other => other !== normalized && this.mappings[player][other] === code);
    if (duplicate) this.mappings[player][duplicate] = old;
    this.mappings[player][normalized] = code;
    this.flush(); this.persist();
  }
  remap(player:PlayerIndex,action:string,code:string):void { this.setBinding(player,action,code); }
  setGamepadBinding(player:PlayerIndex,action:string,index:number):void {
    const normalized = action.toUpperCase() as Button;
    if (!BUTTONS.includes(normalized) || !Number.isInteger(index) || index < 0 || index > 31 || index === 8 || index === 9 || (index >= 12 && index <= 15)) return;
    const old = this.gamepadMappings[player][normalized];
    const duplicate = BUTTONS.find(other => other !== normalized && this.gamepadMappings[player][other] === index);
    if (duplicate) this.gamepadMappings[player][duplicate] = old;
    this.gamepadMappings[player][normalized] = index;
    this.flush(); this.persist();
  }
  gamepadRemap(player:PlayerIndex,action:string,index:number):void { this.setGamepadBinding(player,action,index); }
  setGamepadAssignment(player:PlayerIndex,index:number|null = null):void {
    if (index !== null && (!Number.isInteger(index) || index < -1 || index > 15)) return;
    this.gamepadAssignments[player] = index;
    if (index !== null && index >= 0 && this.gamepadAssignments[player === 0 ? 1 : 0] === index) this.gamepadAssignments[player === 0 ? 1 : 0] = null;
    this.flush(); this.persist();
  }
  getConnectedGamepads():{index:number;name:string}[] { return this.pads().map(pad=>({index:pad.index,name:pad.id})); }
  resetBindings(player?:PlayerIndex):void {
    for (const index of (player === undefined ? [0,1] : [player]) as PlayerIndex[]) {
      Object.assign(this.mappings[index],DEFAULT_KEYBOARD[index]);
      Object.assign(this.gamepadMappings[index],DEFAULT_GAMEPAD);
      this.gamepadAssignments[index] = null;
    }
    this.flush(); this.persist();
  }
  flush():void {
    this.keys.clear();
    this.pending[0].clear(); this.pending[1].clear();
    this.directionTap = [null,null];
    // Treat held controller buttons as held, never as fresh presses on resume.
    for (const player of [0,1] as const) {
      const pad = this.getPad(player);
      this.padHeld[player] = new Set(BUTTONS.filter(button => this.padButton(pad,this.gamepadMappings[player][button])));
    }
  }
  private persist():void {
    try { localStorage.setItem(STORAGE_KEY,JSON.stringify({keyboard:this.mappings,gamepad:this.gamepadMappings,assignments:this.gamepadAssignments})); } catch { /* Private browsing can disable storage. */ }
  }
  private restore():void {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!stored || typeof stored !== 'object') return;
      for (const player of [0,1] as const) {
        for (const action of INPUT_ACTIONS) {
          const code = stored.keyboard?.[player]?.[action];
          if (typeof code === 'string' && /^[A-Za-z][A-Za-z0-9]{0,35}$/.test(code) && !['Escape','KeyR','F3'].includes(code)) this.mappings[player][action] = code;
        }
        for (const button of BUTTONS) {
          const index = stored.gamepad?.[player]?.[button];
          if (Number.isInteger(index) && index >= 0 && index <= 31 && index !== 8 && index !== 9 && !(index >= 12 && index <= 15)) this.gamepadMappings[player][button] = index;
        }
        const assignment = stored.assignments?.[player];
        if (assignment === null || (Number.isInteger(assignment) && assignment >= -1 && assignment <= 15)) this.gamepadAssignments[player] = assignment;
      }
    } catch { /* Old or corrupt settings fall back to defaults. */ }
  }
  destroy():void {
    this.destroyed = true; this.enabled = false; this.flush();
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown',this.onKeyDown);
      window.removeEventListener('keyup',this.onKeyUp);
      window.removeEventListener('blur',this.onBlur);
      window.removeEventListener('gamepaddisconnected',this.onPadDisconnected);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange',this.onVisibility);
  }
}
