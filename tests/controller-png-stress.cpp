// SJ-Controller / SunjooAn. SPDX-License-Identifier: GPL-2.0-or-later
// Windows OBS 33.0.3 isolated libobs test. Build with assertions enabled,
// MSVC /MD /std:c++20, OBS headers, obs.lib and psapi.lib. Put the release
// sj-controller.dll in the working directory and 01-wide.png, 02-narrow.png,
// 03-studio.png, 04-left.png, 05-right.png in fixtures/. Set OBS_TEST_BIN and prepend it to PATH.
#ifdef NDEBUG
#error Assertions are required for this test
#endif
#include <windows.h>
#include <obs-module.h>
#include <obs-frontend-api.h>
#include <cassert>
#include <chrono>
#include <vector>
#include <cstdio>
#include <string>
#include <mutex>
#include <psapi.h>
int main(int argc, char **argv){
 // direct, nested, group, or shared two-level nested scene with a group
 int mode=argc>1?atoi(argv[1]):0;
 int runs=argc>2?atoi(argv[2]):1200;
 bool baseline=argc>3 && !strcmp(argv[3],"baseline");
 bool fade=argc<5 || strcmp(argv[4],"plain");
 _set_error_mode(_OUT_TO_STDERR);
 SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
 const auto bin=_wgetenv(L"OBS_TEST_BIN");assert(bin);
 char home[MAX_PATH];GetCurrentDirectoryA(MAX_PATH,home);
 assert(SetCurrentDirectoryW(bin) && SetDllDirectoryW(bin)); assert(obs_startup("en-US",nullptr,nullptr));
 obs_audio_info ai{48000,SPEAKERS_STEREO};assert(obs_reset_audio(&ai)); obs_video_info v{}; v.graphics_module="libobs-d3d11";v.fps_num=30;v.fps_den=1;v.base_width=v.output_width=1280;v.base_height=v.output_height=720;v.output_format=VIDEO_FORMAT_NV12;v.colorspace=VIDEO_CS_709;v.range=VIDEO_RANGE_PARTIAL;v.gpu_conversion=true;
 assert(obs_reset_video(&v)==0);
 obs_source_info info{};info.id="bench";info.type=OBS_SOURCE_TYPE_INPUT;info.output_flags=OBS_SOURCE_VIDEO|OBS_SOURCE_DO_NOT_DUPLICATE;
 info.get_name=[](void*){return "Bench";};info.create=[](obs_data_t*,obs_source_t*s)->void*{return s;};info.destroy=[](void*){};
 info.get_width=info.get_height=[](void*)->uint32_t{return 10;};info.video_render=[](void*,gs_effect_t*){};
 obs_register_source(&info);info.id="bench2";info.output_flags=OBS_SOURCE_VIDEO;obs_register_source(&info);
 obs_module_t*m=nullptr;
 assert(obs_open_module(&m,"../../core/image-source/image-source.dll","../../data/obs-plugins/image-source")==0 && obs_init_module(m));
 if(fade)assert(obs_open_module(&m,"../../core/obs-transitions/obs-transitions.dll","../../core/obs-transitions/data")==0 && obs_init_module(m));
 std::string dir(home);
 assert(obs_open_module(&m,(dir+"/sj-controller.dll").c_str(),home)==0 && obs_init_module(m));
 auto live=obs_source_create("camera_mix_hybrid_output","live",nullptr,nullptr);
 assert(live && obs_obj_get_data(live));
 auto settings=obs_source_get_settings(live);
 obs_data_set_string(settings,"sj_cache_owner",obs_source_get_uuid(live));
 obs_scene_t *cams[4]{};
 for(int n=0;n<4;n++){
 auto name="cam"+std::to_string(n);
 cams[n]=obs_scene_create(name.c_str());
 auto camera=obs_source_create("bench",(name+"-input").c_str(),nullptr,nullptr);
 obs_scene_add(cams[n],camera);obs_source_release(camera);}
 auto sc=cams[1];
 auto captions=(mode==1||mode==3)?obs_scene_create("captions"):nullptr;
 auto sub=mode==3?obs_scene_create("sub"):nullptr;
 if(captions){
  obs_scene_add(sc,obs_scene_get_source(captions));
  sc=captions;
  if(sub){
   obs_scene_add(cams[3],obs_scene_get_source(captions));
   obs_scene_add(sc,obs_scene_get_source(sub));
   sc=sub;
  }
 }
 if(mode>=2) sc=obs_sceneitem_group_get_scene(obs_scene_add_group(sc,"CG"));
 assert(sc);
 for(auto file:{"01-wide.png","02-narrow.png","03-studio.png","04-left.png","05-right.png"}){
 auto d=obs_data_create();obs_data_set_string(d,"file",(dir+"/fixtures/"+file).c_str());
 auto img=obs_source_create("image_source",file,d,nullptr);assert(img);obs_data_release(d);obs_scene_add(sc,img);obs_source_release(img);}
 Sleep(300);
 auto it=obs_scene_find_source(sc,"01-wide.png");
 auto item=obs_sceneitem_get_source(it);assert(obs_source_get_width(item)>0);
 auto target=captions?obs_scene_find_source(cams[1],"captions"):it;
 if(fade)for(bool show:{false,true}){
  auto effect=obs_source_create_private("fade_transition",show?"Show":"Hide",nullptr);
  assert(effect && obs_obj_get_data(effect));
  obs_sceneitem_set_transition(target,show,effect);
  obs_sceneitem_set_transition_duration(target,show,200);
  obs_source_release(effect);
 }
 std::string cached[5];
 unsigned reloads=0;
 calldata_t prep{};calldata_set_string(&prep,"uuid",obs_source_get_uuid(obs_scene_get_source(cams[1])));
 assert(proc_handler_call(obs_source_get_proc_handler(live),"sj_prepare_png",&prep));calldata_free(&prep);
 auto outer=obs_scene_create("outer");obs_scene_add(outer,live);
 obs_scene_t *previous=nullptr;
 int order[]={0,1,2,1,3,1};
 for(int i=0;i<runs;i++){
 int n=order[i%6];
 bool show=(i/2)%2;
 obs_sceneitem_set_visible(it,show);
 vec2 pos{float(i%123),12.f};obs_sceneitem_set_pos(it,&pos);
 obs_data_set_string(settings,"snapshot_uuid",obs_source_get_uuid(obs_scene_get_source(cams[n])));
 auto start=std::chrono::steady_clock::now();
 auto pgm=obs_scene_duplicate(outer,"PGM",OBS_SCENE_DUP_PRIVATE_COPY);
 double ms=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count();
 auto pi=obs_scene_find_source(pgm,"live");assert(pi);
 calldata_t cd{};
 assert(proc_handler_call(obs_source_get_proc_handler(obs_sceneitem_get_source(pi)),"obs_link_state_v1",&cd));
 auto a=(obs_source_t*)calldata_ptr(&cd,"a");assert(a && calldata_bool(&cd,"frozen"));calldata_free(&cd);
 auto frozen=obs_scene_from_source(a);assert(frozen && frozen!=cams[n]);
 assert(obs_scene_find_source(frozen,("cam"+std::to_string(n)+"-input").c_str()));
 if(n==1 || (mode==3 && n==3)){
 auto descend=[&](const char *name){
  auto node=obs_scene_find_source(frozen,name);assert(node);
  frozen=obs_group_or_scene_from_source(obs_sceneitem_get_source(node));assert(frozen);
 };
 auto checkFade=[&](obs_sceneitem_t *copy){
  assert(copy);
  for(bool visible:{false,true}){
   auto t=obs_sceneitem_get_transition(copy,visible);
   assert(t && t!=obs_sceneitem_get_transition(target,visible));
   assert(!strcmp(obs_source_get_unversioned_id(t),"fade_transition"));
   assert(obs_sceneitem_get_transition_duration(copy,visible)==200);
   obs_sceneitem_set_transition_duration(copy,visible,333);
   assert(obs_sceneitem_get_transition_duration(target,visible)==200);
  }
 };
 if(fade && captions){
  auto link=obs_scene_find_source(frozen,"captions");
  assert(link);
  if(n==1)checkFade(link);
  else for(bool visible:{false,true})assert(!obs_sceneitem_get_transition(link,visible));
 }
 if(captions) descend("captions");
 if(sub) descend("sub");
 if(mode>=2) descend("CG");
 assert(frozen!=sc);
 auto f=obs_scene_find_source(frozen,"01-wide.png");assert(f && (baseline || obs_sceneitem_get_source(f)!=item));
 if(fade && !captions)checkFade(f);
 if(n==1){
  int k=0;
  for(auto file:{"01-wide.png","02-narrow.png","03-studio.png","04-left.png","05-right.png"}){
   auto pic=obs_scene_find_source(frozen,file);assert(pic);
   std::string uuid=obs_source_get_uuid(obs_sceneitem_get_source(pic));
   if(!cached[k].empty() && cached[k]!=uuid)++reloads;
   cached[k++]=uuid;
  }

 }
 obs_sceneitem_set_visible(it,!show);vec2 changed{321.f,13.f};obs_sceneitem_set_pos(it,&changed);
 vec2 actual{};obs_sceneitem_get_pos(f,&actual);
 assert(obs_sceneitem_visible(f)==show && fabs(actual.x-pos.x)<0.1f && obs_sceneitem_get_order_position(f)==(mode?0:1));
 }
 obs_source_release(a);if(previous)obs_scene_release(previous);previous=pgm;
 printf("TAKE %d %d %.4f\n",i,n,ms);
 if(i%120==119){
 obs_wait_for_destroy_queue();int count=0;obs_enum_all_sources([](void*p,obs_source_t*){++*(int*)p;return true;},&count);
 PROCESS_MEMORY_COUNTERS_EX mem{};GetProcessMemoryInfo(GetCurrentProcess(),(PROCESS_MEMORY_COUNTERS*)&mem,sizeof(mem));
 printf("MEM %d %d %zu\n",i+1,count,mem.PrivateUsage/1024);fflush(stdout);}
 Sleep(1);
 }
 printf("IMAGE_REPLACEMENTS %u\n",reloads);
 if(!baseline)assert(reloads==0);
 obs_scene_release(previous);obs_source_remove(obs_scene_get_source(outer));obs_scene_release(outer);obs_data_release(settings);obs_source_release(live);
 for(auto c:cams){obs_source_remove(obs_scene_get_source(c));obs_scene_release(c);}
 for(auto c:{captions,sub})if(c){obs_source_remove(obs_scene_get_source(c));obs_scene_release(c);}
 for(int j=0;j<5;j++)obs_wait_for_destroy_queue();int left=0;obs_enum_all_sources([](void*p,obs_source_t*){++*(int*)p;return true;},&left);printf("LEFT %d\n",left);fflush(stdout);assert(left==0);obs_shutdown();puts("PASS");
}
