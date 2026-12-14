using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using D = System.Collections.Generic.Dictionary<string,object>;
class ConvertCollection {
    const string Title = "OBS Link Controller · SunjooAn · VERSION";
    static D Obj(D d,string k) {return d.ContainsKey(k) ? d[k] as D ?? new D() : new D();}
    static string Get(D d,string k) {return d.ContainsKey(k) ? d[k] as string ?? "" : "";}
    static D[] Rows(D d,string k) {
        return d.ContainsKey(k) ? ((System.Collections.IEnumerable)d[k]).Cast<D>().ToArray() : new D[0];
    }
    [STAThread] static int Main(string[] args) {
        try {
            string path;
            if(args.Length==0) {
                using(var dialog=new OpenFileDialog {Title=Title+" · 내보낸 OBS 장면 모음 선택",Filter="OBS JSON|*.json"}) {
                    if(dialog.ShowDialog()!=DialogResult.OK) return 0;
                    path=dialog.FileName;
                }
            } else path=Path.GetFullPath(args[0]);
            var json=new JavaScriptSerializer {MaxJsonLength=67108864, RecursionLimit=256};
            var doc=json.Deserialize<D>(File.ReadAllText(path,Encoding.UTF8));
            var sources=Rows(doc,"sources");
            var switches=sources.Where(s=>Get(s,"id")=="source_switcher").ToArray();
            var owned=switches.Where(s=>Object.Equals(Obj(s,"settings").ContainsKey("camera_mix_hybrid_output") ? Obj(s,"settings")["camera_mix_hybrid_output"] : null,true)).ToArray();
            if(owned.Length!=1) throw new Exception("기존 컨트롤러 ME1 출력을 하나만 확인할 수 있어야 합니다.");
            var src=owned[0];
            var entries=Rows(Obj(doc,"modules"),"scripts-tool");
            var scripts=entries.Where(s=>Path.GetFileName(Get(s,"path"))=="camera-mix-hybrid.lua").ToArray();
            if(scripts.Length>1) throw new Exception("중복 스크립트를 먼저 확인하세요.");
            var config=scripts.Length==1 ? Obj(scripts[0],"settings") : new D();
            if(Rows(config,"cameras").Length==0) config=Obj(Obj(src,"private_settings"),"sunjoo_controller_v1");
            var inputs=Rows(Obj(src,"settings"),"sources");
            var names=inputs.Select(x=>Get(x,"value")).ToArray();
            if(names.Length<2 || names.Length>16 || names.Distinct().Count()!=names.Length ||
               !names.SequenceEqual(Rows(config,"cameras").Select(x=>Get(x,"value"))) ||
               (Get(config,"output")!="" && Get(config,"output")!=Get(src,"name")) ||
               names.Any(n=>!sources.Any(x=>Get(x,"name")==n && Get(x,"id")=="scene")))
                throw new Exception("ME1 설정과 입력 장면이 일치하지 않아 변환하지 않았습니다.");
            var lua=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"scripts","camera-mix-hybrid.lua");
            if(!File.Exists(lua)) throw new Exception("압축을 풀고 scripts 폴더와 함께 실행하세요.");
            var entry=new D {{"path",lua.Replace('\\','/')},{"settings",config}};
            Obj(doc,"modules")["scripts-tool"]=entries.Except(scripts).Concat(new[]{entry}).ToArray();
            src["id"]=src["versioned_id"]="camera_mix_hybrid_output";
            src["settings"]=new D {{"camera_mix_hybrid_output",true},{"sources",inputs}};
            foreach(var wrapper in sources.Where(s=>Get(s,"id")=="camera_mix_hybrid_output" && Get(Obj(s,"settings"),"live_uuid")==Get(src,"uuid")))
                Obj(wrapper,"settings").Remove("live_uuid");
            doc["name"]=Get(doc,"name")+" (OBS Link)";
            var dest=Path.ChangeExtension(path,"obs-link.json");
            var bytes=new UTF8Encoding(false).GetBytes(json.Serialize(doc));
            using(var stream=new FileStream(dest,FileMode.CreateNew,FileAccess.Write)) stream.Write(bytes,0,bytes.Length);
            if(args.Length==0) MessageBox.Show("새 장면 모음을 가져오세요.\n"+dest+(switches.Length>1?"\n다른 Source Switcher가 남아 있습니다. 플러그인을 유지하세요.":""),Title);
            return 0;
        } catch(Exception e) { if(args.Length==0) MessageBox.Show(e.Message,Title); else Console.Error.WriteLine(e); return 1; }
    }
}
