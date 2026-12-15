declare module '@freesewing/hugo' {
  export class Hugo {
    constructor(settings?: Record<string, unknown>)
    draft(): this
    render(): string
  }
}
declare module '@freesewing/models'

declare module '@freesewing/simon' {
  export const Simon: new (settings?: Record<string, unknown>) => any
}
declare module '@freesewing/teagan' {
  export const Teagan: new (settings?: Record<string, unknown>) => any
}
declare module '@freesewing/charlie' {
  export const Charlie: new (settings?: Record<string, unknown>) => any
}
