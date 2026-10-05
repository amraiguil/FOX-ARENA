export type Screen='loading'|'menu'|'select'|'stage'|'fighting'|'paused'|'moves'|'settings'|'controls'|'credits'|'results'|'error';
/** One UI state owns input routing; battle phases stay in the deterministic simulation. */
export class GameStateManager {
 current:Screen='loading'; previous:Screen='menu';
 change(next:Screen){this.previous=this.current;this.current=next;}
 get simulates(){return this.current==='fighting';}
}
