import {draw} from './plot.mjs';
export const sample = 'X\tY\n0\t2.10\n0.5\t2.63\n1\t3.36\n1.5\t4.18\n2\t5.52\n2.5\t6.88\n3\t8.98\n3.5\t11.39\n4\t14.82\n4.5\t18.78';
const data = document.getElementById('data');
data.value = sample;
document.getElementById('sample').onclick = () => {data.value = sample;};
window.addEventListener('load',()=>draw([0,.5,1,1.5,2,2.5,3,3.5,4,4.5],[2.1,2.63,3.36,4.18,5.52,6.88,8.98,11.39,14.82,18.78]).catch(error=>{document.getElementById('status').textContent=error.message;}));
