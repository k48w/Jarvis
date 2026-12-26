import test from "node:test";
import assert from "node:assert/strict";
import { readBlocks, tableText } from "../src/reading.ts";

test("open fence keeps whitespace and untrusted markup intact", () => {
  const raw = "```c++\r\n  int x;\r\n<img>\r\n";
  assert.deepEqual(readBlocks(raw), [{type:"code", lang:"c++", text:"  int x;\n<img>\n", open:true}]);
  assert.equal(readBlocks(raw+"```")[0].open,false);
});
test("table alignment, escaped pipe, inline code and partial row", () => {
  const [t,partial] = readBlocks("A | B | C\n--- | :---: | ---:\n a\\|b | `x|y` | 30\n| novo |");
  assert.deepEqual(t.align,["left","center","right"]);
  assert.deepEqual(t.rows,[["a|b","`x|y`","30"]]);
  assert.equal(partial.text,"| novo |");
  assert.equal(readBlocks("A | B\n|:--|---|")[0].type,"paragraph");
});
test("lists maintain source numbers and headings stay distinct",()=>{
  const blocks=readBlocks("# T\n4. A\n5. B\n8. C\n- D\n- E\n> citação\n## Outro");
  assert.deepEqual(blocks.map(b=>b.type),["heading","list","list","list","quote","heading"]);
  assert.equal(blocks[1].start,4);
  assert.equal(blocks[2].start,8);
  assert.deepEqual(blocks[3].items,["D","E"]);
});

test("table export isolates fields and neutralizes spreadsheet expressions",()=>{
  assert.equal(tableText(["A","B"],[["=1+1","-4"],["  @cmd","a\tb"]]),"A\tB\n'=1+1\t-4\n'@cmd\ta b");
});
