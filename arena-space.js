// 시즌의 앵커 칸(4세대: 풀밭 칸)은 앞줄 slot 위치에 표시됩니다.
import {season} from './season.mjs';
const ANCHOR_X=season.anchorTile?season.anchorTile.slot%7:null;
// The field is seen from the selected trainer's side in both preparation and combat.
const columns = 7;
export const arenaRows = 8;
const top = 22;
const bottom = 93;
const farWidth = 55.5;
const nearWidth = 87;

function projection(u, v) {
  const span = farWidth + (nearWidth - farWidth) * v;
  return { x: 50 + (u - .5) * span, y: top + (bottom - top) * v };
}

export function arenaPoint(position, rows = arenaRows, flipped = false) {
  const col = flipped ? columns - 1 - position.x : position.x;
  const row = flipped ? rows - 1 - position.y : position.y;
  const u = (col + .55 + .5 * (row & 1)) / 7.6;
  const v = (row + .7) / (rows + .4);
  const p = projection(u, v);
  const width = (farWidth + (nearWidth - farWidth) * v) / 7.6;
  const height = (bottom - top) / (rows + .4) * 4 / 3;
  return {...p, width, height, actorWidth:width*.86, actorHeight:height*.73};
}

export function localCell(slot, opponent = false) {
  const row = Math.floor(slot / columns), col = slot % columns;
  return opponent ? { x: columns-1-col, y: 3-row } : { x: col, y: 4+row };
}

export function arenaCorners(cell, rows = arenaRows, flipped = false) {
  const x=flipped?columns-1-cell.x:cell.x,y=flipped?rows-1-cell.y:cell.y;
  const u = (x + .55 + .5 * (y & 1)) / 7.6;
  const v = (y + .7) / (rows + .4);
  return [[0,-2/3],[1,-1/3],[1,1/3],[0,2/3],[-1,1/3],[-1,-1/3]]
    .map(([a,b]) => projection(u + a*.5/7.6, v + b/(rows+.4)));
}
function tileCorners(x,y,rows){
  return arenaCorners({x,y},rows).map(p => (p.x*10).toFixed(2)+','+(p.y*10).toFixed(2)).join(' ');
}

export function arenaGrid(rows = arenaRows) {
  const tiles=[];
  for(let y=0;y<rows;y++){
    for(let x=0;x<columns;x++){
      const grass=ANCHOR_X!==null&&x===ANCHOR_X&&(y===rows/2||y===rows/2-1);
      tiles.push('<polygon data-x="'+x+'" data-y="'+y+'" class="arena-hex '+(y>=rows/2?'home ':'away ')+(grass?'grass ':'')+'shade-'+((x+2*y)%3)+'" points="'+tileCorners(x,y,rows)+'"/>');
    }
  }
  return '<svg class="arena-hexes" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">'+tiles.join('')+'</svg>';
}
