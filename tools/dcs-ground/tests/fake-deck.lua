-- An object on a deck as native/deck.c offers one: it stands where it was put.
return function(f, r, h)
  local b = { at = { f, r, h }, moved = 0 }
  function b.place() if b.isGone then return nil end return b.at[1], b.at[2], b.at[3] end
  function b.setPlace(x, z, a) if b.isGone then return false end b.at, b.moved = { x, z, a }, b.moved + 1 return true end
  return b
end
