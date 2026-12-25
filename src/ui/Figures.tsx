/** Fixed-width digits. Commas and colons would also take a full cell and leave gaps in large text, so tighten them. */
export const Figures = ({ children }: { children: string }) => (
  <span className="figures">{children.split(/([,:])/).map((part, i) => (i % 2 ? <span key={i} className="tight">{part}</span> : part))}</span>
);
