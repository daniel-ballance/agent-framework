import schema from "./portable.json";

// The editor and the file validator consume the same Pydantic contract.
export const limits = {
  search: schema.$defs.Query.properties.search.maxLength,
  title: schema.properties.title.maxLength,
  note: schema.$defs.Block.properties.text.maxLength,
  blocks: schema.$defs.Page.properties.blocks.maxItems,
  pages: schema.properties.pages.maxItems,
};
