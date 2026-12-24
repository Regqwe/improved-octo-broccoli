import { useEffect, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

function Expression({source}: {source: string}) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current) katex.render(source, ref.current, {displayMode:true, trust:false, throwOnError:false, strict:'ignore'});
  }, [source]);
  return <span ref={ref}/>;
}

export default function Formula({source}: {source: string}) {
  const expressions = source.split(/,\s*\\q{1,2}uad\s*/);
  return <div className="formula">
    {expressions.map((expression, i) => <Expression key={i} source={expression}/>)}
  </div>;
}
