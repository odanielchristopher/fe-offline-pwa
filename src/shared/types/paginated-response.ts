export interface IPaginatedResponse<TData> {
  first: number;
  prev: number | null;
  next: number | null;
  last: number;
  pages: number;
  items: number;
  data: TData[];
}
