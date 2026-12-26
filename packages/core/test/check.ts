import assert from "node:assert/strict";

type J = Record<string, any>;

/** Every link points somewhere real, and every block hangs together: what Scratch needs to open it. */
export function checkSb3(json: J, assets: Record<string, Uint8Array>): void {
  const names = new Set<string>();
  for (const t of json.targets) {
    assert.ok(!names.has(t.name), `two sprites called ${t.name}`);
    names.add(t.name);
    assert.ok(t.costumes.length, `${t.name} has a costume`);
    assert.ok(t.currentCostume >= 0 && t.currentCostume < t.costumes.length);
    for (const c of [...t.costumes, ...t.sounds]) assert.ok(assets[c.md5ext], `picture ${c.name} is there`);
    const used = new Map<string, string>();
    const use = (id: string, by: string) => { assert.ok(t.blocks[id], `${by} points to a real block`); assert.ok(!used.has(id), `${id} is used once`); used.set(id, by); };
    for (const [id, x] of Object.entries<any>(t.blocks)) {
      if (Array.isArray(x)) continue;
      if (x.next) { use(x.next, id); assert.equal(t.blocks[x.next].parent, id); assert.ok(!/^control_(forever|delete_this_clone)$/.test(x.opcode), "nothing after a forever"); }
      assert.equal(x.topLevel, x.parent === null, "loose blocks have no parent");
      if (/^event_when/.test(x.opcode)) assert.equal(x.parent, null, "nothing above a hat");
      for (const inp of Object.values<any>(x.inputs)) for (const e of inp.slice(1)) {
        if (typeof e === "string") { use(e, id); assert.equal(t.blocks[e].parent, id); }
        else if (e && (e[0] === 12 || e[0] === 13)) { const key = e[0] === 12 ? "variables" : "lists"; assert.ok(t[key][e[2]] || json.targets[0][key][e[2]], `variable ${e[1]} exists`); }
      }
      for (const [f, key] of [["VARIABLE", "variables"], ["LIST", "lists"]]) if (x.fields[f]) assert.ok(t[key][x.fields[f][1]] || json.targets[0][key][x.fields[f][1]], `variable ${x.fields[f][0]} exists`);
      if (x.opcode === "procedures_call") assert.ok(Object.values<any>(t.blocks).some((d) => d.opcode === "procedures_prototype" && d.mutation.proccode === x.mutation.proccode), `block ${x.mutation.proccode} is defined`);
    }
  }
}
