'use strict';
/* The header of both weather pages: the menu on a phone, the login button, the link only an admin or a squadron lead sees. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var menu = $('hamburgerBtn'), nav = $('mainNav'), login = $('loginBtn'), user = getUser();
  menu.addEventListener('click', function () {
    var open = nav.classList.toggle('nav-open');
    menu.classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
  });
  if (getToken() && user) { login.textContent = (user.name || 'USER').toUpperCase() + ' ⏻'; login.classList.add('login-btn--logout'); login.onclick = logout; }
  $('wxAdminLink').hidden = !isBookingAdminRole(getToken());
})();
