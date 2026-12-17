import Component from '@glimmer/component';

const Row = <template><li>{{@item.name}}</li></template>;

export default class Demo extends Component<{ Args: { items: string[]; mode: string } }> {
  get shown() {
    if (this.args.mode === 'a' || this.args.mode === 'b') {
      return this.args.items.filter((i) => i.length > 2 && i !== 'x');
    }
    return this.args.items;
  }

  pick = (item: string, why?: string) => {
    for (const i of this.args.items) {
      if (i === item) return why ? i : null;
    }
    return null;
  };

  <template>
    {{#if this.shown.length}}
      <ul>
        {{#each this.shown as |item|}}
          {{#if (eq item "x")}}<Row @item={{item}} />{{else if @mode}}<b>{{item}}</b>{{/if}}
        {{/each}}
      </ul>
    {{else}}
      <p>None</p>
    {{/if}}
  </template>
}
