import {ringSeconds} from './schema.ts';

const banks=[
  ['Wood',[105,196,284,399,538,688,1043,2100]],
  ['Ceramic',[176,269,408,588,870,1242,1598,2364]],
  ['Glass',[294,445,673,934,1309,1747,2392,3187]],
  ['Sympathetic · D + A',[146.83,220,293.66,440,587.33,880,1174.66,1320]],
  ['Sympathetic · Scale',[146.83,174.61,196,220,261.63,293.66,349.23,440]],
  ['Sympathetic · Choir',[294,367,440,514,587,661,734,881]]
] as const;

export function ResonantBody({values,edit,busy}:{values:number[],edit:(id:number,v:number)=>void,busy:boolean}){
  const [amount,size,model,decay]=values;
  const position=Math.max(0,Math.min(5,model*6/65536-.5));
  const index=Math.floor(position), blend=position-index, next=Math.min(5,index+1);
  const morph=blend<.001?banks[index][0]:blend>.999?banks[next][0]:
    banks[index][0].split(' · ').pop()+' → '+banks[next][0].split(' · ').pop()+' '+Math.round(blend*100)+'%';
  const mix=amount/65535, pitch=1-size/32768, seconds=.1*2**(decay/11500);
  const modes=banks[index][1].map((hz,i)=>(hz+(banks[next][1][i]-hz)*blend)*2**pitch);
  const descriptions=[mix?Math.round(mix*100)+'%':'Off',(pitch*12).toFixed(1)+' st','',seconds.toFixed(2)+' s'];
  return <fieldset className="body-panel resonance" disabled={busy}><legend>Resonance</legend>
    <select aria-label="Resonance bank" value={Math.round(position)} onChange={e=>edit(2,Math.floor((Number(e.target.value)+.5)*65536/6))}>
      {banks.map(([name],i)=><option key={name} value={i}>{name}</option>)}
    </select>
    <label className="bank-morph">Morph<input type="range" min="0" max="5000" value={Math.round(position*1000)}
      aria-valuetext={morph} onChange={e=>edit(2,Math.round((Number(e.target.value)/1000+.5)*65536/6))}/></label>
    <output>{morph}</output>
    <svg viewBox="0 0 260 48" role="img" aria-label={`Resonances in Hz, ${modes.map(Math.round).join(', ')}`}>
      <path d="M4 35H256" stroke="currentColor" opacity=".3"/>
      {modes.map((hz,i)=>{
        const x=8+34*Math.log2(hz/50), width=2+8/(1+seconds*5), h=6+26*mix/(1+hz/3100);
        return <path key={i} d={`M${x-width} 35 Q${x} 35 ${x} ${35-h} Q${x} 35 ${x+width} 35`}
          fill="var(--synth-2)" stroke="var(--synth-2)" opacity={.3+.7*mix}><title>{Math.round(hz)} Hz</title></path>;
      })}
      {[100,400,1600,6400].map((hz,i)=><text key={hz} x={42+i*68} y="46" textAnchor="middle" fill="currentColor" fontSize="10">{hz}</text>)}
    </svg>
    {['Mix','Tune','','Decay'].map((label,i)=>label&&<label key={label}>{label}
      <input type="range" min="0" max="65535" value={i===1?65535-values[i]:values[i]} aria-label={'Resonance '+label}
        aria-valuetext={descriptions[i]} onChange={e=>edit(i,i===1?65535-Number(e.target.value):Number(e.target.value))}/><span>{descriptions[i]}</span></label>)}
  </fieldset>;
}

// A3 reference. Solve the two allpass phases for each partial, keeping
// the fundamental fixed. The ticks show the undisplaced harmonic series.
export function Partials({v}:{v:number[]}){
  const stiffness=v[6], u=Math.max(0,5*stiffness-4), omega=2*Math.PI*220/44100;
  const a=-.85*stiffness-.11*Math.max(0,(stiffness-.65)/.35)**2;
  const d=Math.max((1-a)/(1+a),Math.tan((.37*u+.16*u**4)*Math.PI/2)/Math.tan(omega/2));
  const phase=(n:number)=>2/Math.PI*Math.atan(d*Math.tan(n*omega/2));
  const length=1-phase(1);
  return <div className="partial-view">Dispersion
    <svg viewBox="0 0 200 28" role="img" aria-label="A3 partials relative to harmonic ticks">
      {Array.from({length:16},(_,i)=>{
        let lo=i+1,hi=lo/length;
        for(let j=0;j<10;j++){
          const n=(lo+hi)/2;
          if(length*n+phase(n)<i+1)lo=n;else hi=n;
        }
        return <g key={i}><path d={`M${lo*12} 20v-${18/(1+i*(.06+v[1]))}`} stroke="var(--synth-1)" strokeWidth="3"/>
          <path d={`M${(i+1)*12} 23v4`} stroke="currentColor"/></g>;
      })}
    </svg><span title="Estimated ring after material loss">{ringSeconds(v[0]*65535,v[1]).toFixed(2)} s</span>
  </div>;
}
