// Runs in the page's own world on AI sites (manifest "world": "MAIN"), before the site's code.
// Many apps open the file picker from an <input type="file"> that was never added to the page, so
// Shield's upload check can't see the files being chosen. When the site opens such a picker, this
// puts the input into a hidden holder on the page first. Nothing else changes for the site.
// No network access, no data read: it only moves the element.
(() => {
  const proto = HTMLInputElement.prototype;
  const HOLDER_ID = "sanity-shield-file-inputs";
  const connect = (input: HTMLInputElement) => {
    if (input.type !== "file" || input.isConnected) return;
    let holder = document.getElementById(HOLDER_ID);
    if (!holder) {
      holder = document.createElement("div");
      holder.id = HOLDER_ID;
      holder.hidden = true;
      holder.style.display = "none";
      (document.body ?? document.documentElement).appendChild(holder);
    }
    holder.appendChild(input);
  };
  const click = proto.click;
  proto.click = function (this: HTMLInputElement) {
    connect(this);
    return click.call(this);
  };
  const showPicker = (proto as HTMLInputElement & { showPicker?: () => void }).showPicker;
  if (showPicker) {
    (proto as HTMLInputElement & { showPicker: () => void }).showPicker = function (this: HTMLInputElement) {
      connect(this);
      return showPicker.call(this);
    };
  }
})();
