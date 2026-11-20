/** Remontado a cada navegação: dá à página nova um esmaecer curto de entrada. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
