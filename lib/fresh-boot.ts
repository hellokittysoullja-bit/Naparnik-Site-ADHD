/**
 * Страница прошлой версии просит кусок кода, которого на сервере уже нет (01.01): сайт обновился, пока она была открыта или лежала на
 * телефоне. Раньше такой экран молчал навсегда: лист не открывался, а недогруженная страница не оживала. Теперь она один раз
 * берёт свежую версию и открывается заново. Память, идущая сессия и черновик — на устройстве, поэтому ничего не теряется.
 *
 * Стоит встроенным в <head> (components/page-frame.tsx): работает, даже когда не загрузился ни один файл. Сети нет или она
 * сорвалась — не трогаем: перезагружает только честный ответ сервера «такого файла нет»
 */
export const FRESH_BOOT = `addEventListener('error',function(e){var t=e.target,u=t&&(t.src||t.href);if(!u||typeof u!=='string'||u.indexOf('/_next/static/')<0)return;try{if(sessionStorage.getItem('naparnik:refetched'))return}catch(x){return}fetch(u,{cache:'reload'}).then(function(r){if(r.status!==404)return;return fetch(location.pathname,{cache:'reload'}).then(function(p){if(!p.ok)return;sessionStorage.setItem('naparnik:refetched','1');location.reload()})}).catch(function(){})},true)`
