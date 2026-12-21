using System;
using System.IO;
using System.Text;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class Editor : Form {
    readonly WebView2 web = new WebView2 { Dock=DockStyle.Fill, DefaultBackgroundColor=Color.FromArgb(27,30,37) };
    readonly string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SunjooAn","SJControllerPro");
    readonly bool probe = Environment.GetEnvironmentVariable("SJ_EDITOR_QA")=="1";
    readonly StreamWriter writer = new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true};
    bool dirty, shutdown;
    string config => Path.Combine(folder,"window.txt");
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr handle);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr handle,int mode);
    [STAThread] static void Main(){
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Editor());
    }
    Editor(){
        if(probe) folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"qa");
        Directory.CreateDirectory(folder);
        Text="SJ-Controller Pro  ·  SunjooAn  v2.2.5";
        StartPosition=FormStartPosition.Manual;
        AutoScaleMode=AutoScaleMode.None;
        var area=Screen.FromPoint(Cursor.Position).WorkingArea;
        var box=new Rectangle(area.X+(area.Width-1280)/2,area.Y+(area.Height-850)/2,1280,850);
        bool max=false;
        try{
            var a=File.ReadAllLines(config);
            var saved=new Rectangle(int.Parse(a[0]),int.Parse(a[1]),int.Parse(a[2]),int.Parse(a[3]));
            if(saved.Width>=900&&saved.Height>=600){
                box=saved;
                area=Screen.FromRectangle(box).WorkingArea;
                TopMost=a[4]=="1";max=a[5]=="1";
            }
        }catch(Exception){}
        MinimumSize=new Size(Math.Min(900,area.Width),Math.Min(600,area.Height));
        box.Width=Math.Min(area.Width,box.Width);
        box.Height=Math.Min(area.Height,box.Height);
        box.X=Math.Max(area.Left,Math.Min(box.X,area.Right-box.Width));
        box.Y=Math.Max(area.Top,Math.Min(box.Y,area.Bottom-box.Height));
        Bounds=box;
        if(max)WindowState=FormWindowState.Maximized;
        Controls.Add(web);
        Shown+=async (sender,e)=>await Init();
        FormClosing+=(sender,e)=>{
            if(!shutdown && dirty && e.CloseReason==CloseReason.UserClosing &&
               MessageBox.Show(this,"저장하지 않은 키 편집 내용이 있습니다. 닫을까요?",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){
                e.Cancel=true;return;
            }
            var b=WindowState==FormWindowState.Normal?Bounds:RestoreBounds;
            try{File.WriteAllLines(config,new[]{b.X.ToString(),b.Y.ToString(),b.Width.ToString(),b.Height.ToString(),TopMost?"1":"0",WindowState==FormWindowState.Maximized?"1":"0"});}catch(IOException){}
        };
    }
    async Task Init(){
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(folder,"WebView2"));
            await web.EnsureCoreWebView2Async(env);
            var core=web.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            var url=new Uri(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"settings.html")).AbsoluteUri;
            core.NavigationStarting+=(s,e)=>e.Cancel=e.Uri!=url;
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.WebMessageReceived+=(s,e)=>{
                if(e.Source!=url)return;
                var data=e.TryGetWebMessageAsString();
                if(data=="pin"){TopMost=!TopMost;Pin();}
                else if(data=="dirty")dirty=true;
                else if(data=="clean")dirty=false;
                else if(data=="ready"){if(!IsWindowVisible(Handle)) ShowWindow(Handle,WindowState==FormWindowState.Maximized?3:5);Pin();writer.WriteLine("ready");}
                else if(data.StartsWith("{")&&!data.Contains("\n"))writer.WriteLine(data);
            };
            core.NavigationCompleted+=(s,e)=>{if(!e.IsSuccess){Environment.ExitCode=2;Close();}};
            core.Navigate(url);
            var reader=new StreamReader(Console.OpenStandardInput(),Encoding.UTF8);
            while(!IsDisposed){
                string line=await Task.Run(()=>reader.ReadLine());
                if(line==null||line=="exit"){shutdown=true;Close();return;}
                if(line=="focus"){if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;ShowWindow(Handle,5);Activate();BringToFront();}
                else if(probe&&line=="qa"){
                    string result=await core.ExecuteScriptAsync("JSON.stringify([document.title,document.body.innerText.slice(0,2000),document.body.scrollWidth,innerWidth])");
                    writer.WriteLine("qa "+Width+" "+Height+" "+TopMost+" visible="+IsWindowVisible(Handle)+" "+result);
                }else if(probe&&line=="resize"){Bounds=new Rectangle(40,40,1010,710);TopMost=true;Pin();}
                else if(line.StartsWith("{"))core.PostWebMessageAsJson(line);
            }
        }catch(Exception e){
            if(!IsDisposed){Console.Error.WriteLine(e.GetType().Name);Environment.ExitCode=2;shutdown=true;Close();}
        }
    }
    void Pin(){web.CoreWebView2.PostWebMessageAsJson(TopMost?"{\"pin\":true}":"{\"pin\":false}");}
}