const fs=require("fs");
const p=JSON.parse(fs.readFileSync("app.json","utf8"));
const a=p.expo;
a.name="Material Atlas"; a.slug="material-atlas-ios"; a.icon="./assets/icon.png";
a.ios={...a.ios,bundleIdentifier:"com.materialatlas.app",buildNumber:"1",supportsTablet:true,infoPlist:{ITSAppUsesNonExemptEncryption:false}};
if(fs.existsSync("../public/icon-512.png")) fs.copyFileSync("../public/icon-512.png","assets/icon.png");
fs.writeFileSync("app.json",JSON.stringify(p,null,2));
