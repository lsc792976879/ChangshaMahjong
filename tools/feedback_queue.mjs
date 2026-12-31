// Run locally on the host as the game service user. No HTTP management routes.
import {feedbackQueue} from '../server/feedback.mjs';
const [dir,cmd,...args]=process.argv.slice(2);
if(!dir||!['list','mark'].includes(cmd))throw Error('feedback_queue.mjs DIR list [status] [after] | mark ID UPDATED STATUS NOTE');
const q=feedbackQueue(dir);
try{
  const [a,b,c,...note]=args;
  const result=cmd==='list'?q.list(a,Number(b??0)):q.mark(Number(a),Number(b),c,note.join(' '));
  console.log(JSON.stringify(result));
}finally{q.close();}
