import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HAND_W,localRow,opponentRow} from '../js/handLayout.js';
import {meldColumns} from '../js/chiPicker.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);

test('本家从零到四副露均预留摸牌位，不移动已有副露，牌组和手牌独立分隔',()=>{
  for(const [width,inset] of [[568,75],[667,69],[844,84],[1280,132],[1920,155],[2560,150]]){
    const base=localRow(width,inset,0);
    const bound=HAND_W*(.5-inset/width);
    for(let n=0;n<=4;n++){
      const row=localRow(width,inset,n);
      const {step,meldAt,handAt}=row;
      const mw=row.meldScale*28;
      const rest=13-3*n;
      close(step,base.step);
      assert.ok(mw<.90*step&&mw>.75*step);
      close(row.start,handAt(0)-step/2);
      close(handAt(rest,true)-handAt(rest-1),1.5*step);
      assert.ok(handAt(rest,true)+step/2<=bound+1e-6);
      assert.ok(row.start>=-bound-1e-6);
      for(let j=0;j<n;j++){
        const left=meldAt(j,0)-mw/2,right=meldAt(j,2)+mw/2;
        close(meldAt(j,0),base.meldAt(j,0));
        close(right-left,3*mw);
        assert.ok(left>=-bound-1e-6);
        if(j+1<n)assert.ok(meldAt(j+1,0)-mw/2-right>=.25*step);
        else close(row.start-right,.5*step);
      }
    }
  }
});

test('上家、对家、下家摸牌位在手牌外侧，第四副也有间距',()=>{
  const step=33.9*.80;
  for(const seat of [1,2,3])for(const edge of [175,223,284]){
    const sign=seat===3?-1:1;
    const base=opponentRow(seat,0,step,edge);
    for(let n=0;n<=4;n++){
      const {ratio,rest,handAt,meldAt}=opponentRow(seat,n,step,edge);
      const mw=step*ratio;
      close(sign*(handAt(rest-1)-handAt(rest,true)),1.5*step);
      for(let i=1;i<rest;i++)close(sign*(handAt(i-1)-handAt(i)),step);
      for(let j=0;j<n;j++){
        close(meldAt(j,0),base.meldAt(j,0));
        close(sign*(meldAt(j,2)-meldAt(j,0)),2*mw);
        if(j+1<n)assert.ok(sign*(meldAt(j,0)-meldAt(j+1,2))-mw>=.3*step);
        else assert.ok(sign*(meldAt(j,0)-handAt(0))-(mw+step)/2>=.5*step);
      }
    }
  }
});

test('碰改杠始终在中间叠牌，后续副露与已有手牌坐标不动',()=>{
  const row=localRow(1280,132,2);
  const slots=(meld)=>meldColumns(meld).flatMap((col,i)=>col.map(()=>row.meldAt(0,i)));
  const [a,b,c]=slots({type:'peng',tiles:[5,5,5]});
  for(const concealed of [true,false]){
    assert.deepEqual(slots({type:'kai_gang',tiles:[5,5,5,5],concealed}),[a,b,b,c]);
  }
  assert.ok(c<row.meldAt(1,0)&&row.meldAt(1,2)<row.handAt(0));
});
