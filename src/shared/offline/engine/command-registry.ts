import { warnInDevelopment } from './development-warning';

/** The sole declaration of a stable command type and its execution function. */
export type CommandDefinition<P = unknown, R = unknown> = {
  type: string;
  execute: (payload: P) => R | Promise<R>;
};

/** Holds the first declaration of each type and reports new registrations. */
export class CommandRegistry {
  private readonly definitions = new Map<string, CommandDefinition>();
  private readonly onRegistered: (type: string) => void;

  constructor(onRegistered: (type: string) => void) {
    this.onRegistered = onRegistered;
  }

  define<P, R>(definition: CommandDefinition<P, R>): void {
    const existing = this.get(definition.type);
    if (existing) {
      if (existing.execute !== definition.execute) {
        warnInDevelopment(
          `Offline command type "${definition.type}" is already defined with a different execute function.`,
        );
      }
      return;
    }
    this.definitions.set(definition.type, definition as CommandDefinition);
    this.onRegistered(definition.type);
  }

  get(type: string): CommandDefinition | undefined {
    return this.definitions.get(type);
  }
}
