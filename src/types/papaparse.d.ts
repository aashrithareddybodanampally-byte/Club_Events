declare module "papaparse" {
  export interface ParseError {
    type: string;
    code: string;
    message: string;
    row?: number;
  }

  export interface ParseResult<T> {
    data: T[];
    errors: ParseError[];
    meta: {
      delimiter: string;
      linebreak: string;
      aborted: boolean;
      truncated: boolean;
      cursor: number;
      fields?: string[];
    };
  }

  export interface ParseConfig<T> {
    delimiter?: string;
    newline?: string;
    quoteChar?: string;
    escapeChar?: string;
    header?: boolean;
    transformHeader?: (header: string, index: number) => string;
    dynamicTyping?: boolean | Record<string | number, boolean>;
    preview?: number;
    encoding?: string;
    worker?: boolean;
    comments?: boolean | string;
    skipEmptyLines?: boolean | "greedy";
    fastMode?: boolean;
    transform?: (value: string, field: string | number) => unknown;
    complete?: (results: ParseResult<T>) => void;
    error?: (error: Error, file?: unknown) => void;
    download?: boolean;
  }

  export function parse<T>(
    input: string,
    config?: ParseConfig<T> & { header?: false }
  ): ParseResult<T>;
  export function parse<T>(
    input: string,
    config: ParseConfig<T> & { header: true }
  ): ParseResult<T>;

  const Papa: {
    parse: typeof parse;
  };

  export default Papa;
}
