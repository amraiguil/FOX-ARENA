import type { BattleView, Fighter } from '../types';

type Snapshot=Pick<Fighter,'x'|'y'|'state'|'stateFrame'|'move'|'moveFrame'>;
/** Render between fixed ticks without changing inputs, collisions or move data. */
export class FighterPresentation {
  private view:BattleView|null=null;
  private frame=-1;private round=0;private previous:Snapshot[]=[];
  capture(view:BattleView):void {
    this.view=view;this.frame=view.frame;this.round=view.round;
    this.previous=view.fighters.map(({x,y,state,stateFrame,move,moveFrame})=>({x,y,state,stateFrame,move,moveFrame}));
  }
  sample(view:BattleView,index:number,alpha:number):Fighter {
    const fighter=view.fighters[index],before=this.previous[index];
    // A new match, reset or round relocation must never interpolate across arenas.
    if(this.view!==view||!before||this.round!==view.round||view.frame!==this.frame+1||Math.abs(fighter.x-before.x)>3)return fighter;
    const t=view.hitstop?1:Math.max(0,Math.min(1,alpha));
    const continuous=before.state===fighter.state&&before.move===fighter.move;
    return {...fighter,x:before.x+(fighter.x-before.x)*t,y:before.y+(fighter.y-before.y)*t,
      stateFrame:continuous?before.stateFrame+(fighter.stateFrame-before.stateFrame)*t:fighter.stateFrame,
      moveFrame:continuous?before.moveFrame+(fighter.moveFrame-before.moveFrame)*t:fighter.moveFrame};
  }
}
