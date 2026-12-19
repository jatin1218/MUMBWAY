import React from 'react'
const repeat=(n,f)=>Array.from({length:n},(_,i)=><g key={i}>{f(i)}</g>)
export default function Landmark({kind}){
return <svg className="art" viewBox="0 0 176 132" aria-hidden="true">
<circle cx="118" cy="64" r="46" fill="currentColor" opacity=".13"/>
<circle cx="132" cy="51" r="22" fill="currentColor" opacity=".16"/>
{repeat(14,i=><path d={`M${i*12+10} 124v-${14+i*23%34}h${8+i%6}V124Z`} fill="currentColor" opacity=".12"/>)}
<g stroke="currentColor" fill="none" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round">
<path d="M64 43q4 -1 6 3q2 -4 6 -4M52 50q3 -1 4 2q2 -3 4 -3M148 27q3 -1 5 2q1 -4 6 -4"/>
{kind===0?<g transform="translate(8,0)">
<path d="M78 130V72l3 -4v-9l3 -6v-9l6 -6 6 -22 6 22 6 6v9l3 6v9l3 4v58Z" fill="currentColor" fillOpacity=".12"/>
<path d="M96 7v16M86 43h20M83 55h26M81 61h30M78 72h36M78 78h36M78 96h36M78 103h36M83 112v18M109 112v18M90 38h12M96 25v13M84 52v-13M108 52v-13M81 67h30M92 54v-6q4-8 8 0v6"/>
<circle cx="96" cy="87" r="7"/><path d="M96 82v5l4 2M88 130v-15q8 -19 16 0v15"/>
{repeat(3,i=><path transform={`translate(${i*9},0)`} d="M85 67v-4M88 67v-4M85 72v6M88 72v6"/>)}
{repeat(2,i=><g transform={`translate(${i?114:38} 0)`}><path d="M0 130v-25l8 -7 6 -8 6 8 8 -2 12 -14v48M0 105h40M14 84v8M0 109h40M0 125h40"/>
{repeat(4,j=><path transform={`translate(${j*10} 0)`} d="M2 123v-8q3 -7 6 0v8Z"/>)}</g>)}
</g>:kind===1?<g>
{[85,134].map((x,i)=><g key={x} transform={`translate(${x} 105) scale(${i?1:.68})`}>
<path d="M-9 8L-2 -83H2L9 8H6L0 -57L-6 8Z" fill="currentColor" fillOpacity=".25"/>
{repeat(11,j=><path strokeWidth=".8" d={`M-2 ${-77+4*j}L-${60-j*5} 0M2 ${-77+4*j}L${60-j*5} 0`}/>)}</g>)}
<path d="M9 106Q105 101 183 105M8 109Q101 104 183 108M24 123h40m11 0h85m-112 5h36m22 -1h58"/>
{repeat(9,i=><path d={`M${34+17*i} 108v10h4v-10`}/>)}
</g>:<g>
{[66,91,110,136,158].map((x,i)=><g key={x} transform={`translate(${x} ${[80,54,69,37,65][i]})`}><path d="M0 88V0l14 -6 5 5v89Zm14 -94v92M6 -3v-7M0 4l14 -5" fill="currentColor" fillOpacity=".1"/>
{repeat(12,j=><path d={`M3 ${9+j*6}l8 -3m6 2v2`}/>)}</g>)}
<path d="M37 120q6-38 23-46m0 0q-13-6-25 7 13-4 25-7-7-17-16-14 10 2 16 14 3-18 13-18-9 8-13 18 15-11 19 4-7-6-19-4 12 5 10 18-4-11-10-18"/>
</g>}
</g></svg>}
