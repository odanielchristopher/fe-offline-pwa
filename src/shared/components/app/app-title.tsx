export function AppTitle({ children }: { children?: React.ReactNode }) {
  return (
    <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-200">
      {children}
    </h1>
  );
}
