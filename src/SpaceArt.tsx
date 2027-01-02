/** Folded ledger sheets with a different top plate for each space type. */
export default function SpaceArt({type}:{type:'family'|'group'|'directory'}){
  return <svg aria-hidden="true" viewBox="0 0 166 126" className={'sp-art '+type} fill="none" strokeLinejoin="round" strokeLinecap="round">
    <g stroke="#77baff" strokeWidth=".8" opacity=".42" strokeDasharray="3 5">
      <path d="M0 81 150 6M12 112 166 35M0 35 166 118M8 3 166 82"/>
      <ellipse cx="84" cy="66" rx="77" ry="46"/>
    </g>
    {[32,16,0].map((y,i)=><g key={y} className="sp-layer" transform={'translate(0 '+y+')'}>
      <path d="M23 44v5q0 3 4 5l51 26q6 3 12 0l51-26q4-2 4-5v-5" stroke="#94c9ff" fill="#19539d"/>
      <path d="M27 39 78 13q6-3 12 0l51 26q8 4 0 8L90 73q-6 3-12 0L27 47q-8-4 0-8Z"
        stroke={i===2?'#d4ebff':'#82c2ff'} fill={['#18477a','#2067b8','#3984e8'][i]}/>
      <path d="m32 49 45 23" stroke="white" opacity=".5"/>
    </g>)}
    <g stroke="#fff" strokeWidth="2" key={type} className="sp-mark">
      {type==='family'?<>
        <path d="M56 44 75 18l23-9 17 20-20 11-20-22M62 38v13l28 14 21-11V32M90 65V35" fill="#2264be"/>
        <path d="M71 55V41l10 5v14M98 44l7-4v8l-7 4Z" fill="#9de1ff"/>
      </>:type==='group'?<>
        <path d="M56 49q-14-8 4-14t21 5q3 10 18 5l12-6" strokeDasharray="3 4"/>
        <path d="M108 39s-13-13-13-22a13 13 0 1 1 26 0c0 9-13 22-13 22Z" fill="#11746f"/>
        <circle cx="108" cy="17" r="4"/><ellipse cx="60" cy="51" rx="6" ry="3" fill="#7eead2"/>
      </>:<g fill="#2362ae">
        <path d="m53 42 11 6V35l-11-6Zm22 11 11 6V33l-11-6Zm22-10 11 6V14L97 8Z"/>
        <path d="m64 48 8-4V31l-8 4Zm22 11 8-4V29l-8 4Zm22-10 8-4V10l-8 4Z" fill="#91d6ff"/>
        <path d="m53 29 8-4 11 6-8 4Zm22-2 8-4 11 6-8 4ZM97 8l8-4 11 6-8 4Z" fill="white"/>
      </g>}
    </g>
    <path d="M19 18h8m-4-4v8m115 65h8m-4-4v8" stroke="#9be1ff" strokeWidth="1.5"/>
  </svg>
}
