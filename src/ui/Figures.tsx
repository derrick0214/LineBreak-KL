/** 等宽数字。等宽字体的逗号和冒号也占一整格，大字时会断开，所以收窄。 */
export const Figures = ({ children }: { children: string }) => (
  <span className="figures">{children.split(/([,:])/).map((part, i) => (i % 2 ? <span key={i} className="tight">{part}</span> : part))}</span>
);
