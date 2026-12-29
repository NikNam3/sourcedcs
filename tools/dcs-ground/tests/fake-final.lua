-- An aircraft DCS flies down to a sailing ship, by itself beside the line and floating before the deck; what it is moved by comes on top.
return function(o)
  local b = { x = 0, z = 0, h = o.shipHeading or 0, f = o.f, right = o.right, y = o.y, ms = o.ms or 30, most = 0, nudged = 0 }
  local TAN = math.tan(math.rad(9))
  function b.at() -- 10 m right of her middle at 0, the landing area 9 degrees left
    if b.isGone then return nil end
    local r = 10 - b.f * TAN + b.right
    return { x = b.x + b.f * math.cos(b.h) - r * math.sin(b.h), y = b.y, z = b.z + b.f * math.sin(b.h) + r * math.cos(b.h) }
  end
  function b.ship() return { x = b.x, z = b.z, heading = b.h } end
  function b.nudge(dx, dy, dz)
    b.most, b.nudged = math.max(b.most, math.sqrt(dx * dx + dy * dy + dz * dz)), b.nudged + 1
    b.f, b.y = b.f + dx * math.cos(b.h) + dz * math.sin(b.h), b.y + dy
    b.right = b.right + dz * math.cos(b.h) - dx * math.sin(b.h)
    return true
  end
  function b.fly(dt) -- DCS: down its own slope, which ends a little above the deck
    b.x, b.z = b.x + 7 * math.cos(b.h) * dt, b.z + 7 * math.sin(b.h) * dt
    b.f = b.f + b.ms * dt
    b.y = math.max(22, b.y + (b.f < -90 and -1.8 or -0.2) * dt)
    if b.f > -40 and b.y < 22.3 then b.ms = math.max(0, b.ms - 20 * dt) end -- the wires
  end
  return b
end
