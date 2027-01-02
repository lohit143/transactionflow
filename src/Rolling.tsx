// Each digit is a strip of 0-9 that turns to its value, on first show and on every change.
export default function Rolling({ text }: { text: string }) {
  return <>
    <span className="sr-only">{text}</span>
    <bdi className="rolling" aria-hidden="true">
      {Array.from(text, (char, i) => /[0-9]/.test(char) ? (
        <i key={text.length - i} className="digit">
          <i style={{ transform: 'translateY(-' + char + '0%)' }}>0123456789</i>
        </i>
      ) : char)}
    </bdi>
  </>;
}
