import type { RetiredAction } from '../engine-options';

/**
 * The command types an application no longer declares, and what happens to
 * the stored commands of each.
 */
export class RetiredTypes {
  private readonly actions: Readonly<Record<string, RetiredAction>>;

  constructor(actions: Readonly<Record<string, RetiredAction>> = {}) {
    for (const [type, action] of Object.entries(actions)) {
      if (action !== 'discard' && action !== 'fail') {
        throw new RangeError(
          `Retired offline command type "${type}" needs the action "discard" or "fail".`,
        );
      }
    }
    this.actions = { ...actions };
  }

  /** The retired type names, for the registry to refuse declaring them. */
  get types(): readonly string[] {
    return Object.keys(this.actions);
  }

  /**
   * The action for a stored command of `type`, or `undefined` when the type is
   * not retired.
   *
   * @remarks
   * A discard becomes a failure when later commands share the lane or depend
   * on it, so they do not run without the command that came before them.
   */
  actionFor(
    type: string,
    hasFollowers: () => boolean,
  ): RetiredAction | undefined {
    const configured = this.actions[type];
    return configured === 'discard' && hasFollowers() ? 'fail' : configured;
  }
}
